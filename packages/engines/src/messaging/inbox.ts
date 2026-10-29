import { maskPii } from "@ai-asistan/ai";
import { sendWhatsAppText } from "@ai-asistan/channels";
import { getDb, withTenant, type Database, type ScopedDb, type TenantContext } from "@ai-asistan/db";
import { contacts, conversations, locations, messages } from "@ai-asistan/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { recordEvent } from "../metrics/events";
import {
  assertWindowOpen,
  DeliveryError,
  markFailed,
  markSent,
  whatsappTarget,
  type WhatsAppTarget,
} from "./delivery";
import { listChatMessages, type TestChatMessage } from "./test-chat";

/**
 * The business's inbox: real customer conversations (test chats excluded). Location
 * visibility comes from RLS, so staff only ever see their own locations.
 *
 * States, as the owner sees them:
 *   waiting   - the assistant handed over; a person must answer (status pending_human)
 *   mine      - a person took over; the assistant is silent (handled_by human)
 *   assistant - the assistant is answering (handled_by ai)
 *   closed
 */
export type InboxState = "waiting" | "mine" | "assistant" | "closed";

export function inboxState(c: { status: string; handledBy: string }): InboxState {
  if (c.status === "closed") return "closed";
  if (c.status === "pending_human") return "waiting";
  return c.handledBy === "human" ? "mine" : "assistant";
}

export interface InboxItem {
  id: string;
  state: InboxState;
  contactName: string | null;
  locationName: string;
  channel: string;
  lastMessage: string | null;
  lastMessageAt: Date | null;
}

const STATE_ORDER: Record<InboxState, number> = { waiting: 0, mine: 1, assistant: 2, closed: 3 };

type ConversationRow = typeof conversations.$inferSelect;

/** Joins contact, location and the latest message onto conversations, in as few queries as possible. */
async function toItems(db: ScopedDb, rows: ConversationRow[]): Promise<InboxItem[]> {
  if (!rows.length) return [];
  const people = await db.select(contacts, inArray(contacts.id, [...new Set(rows.map((r) => r.contactId))]));
  const places = await db.select(
    locations,
    inArray(locations.id, [...new Set(rows.map((r) => r.locationId))]),
  );
  const all = await db.select(
    messages,
    inArray(
      messages.conversationId,
      rows.map((r) => r.id),
    ),
  );
  // The preview is what the customer last said: that is what the person has to answer
  const latest = new Map<string, (typeof all)[number]>();
  const latestFromCustomer = new Map<string, (typeof all)[number]>();
  for (const m of all) {
    const current = latest.get(m.conversationId);
    if (!current || m.createdAt > current.createdAt) latest.set(m.conversationId, m);
    if (m.role !== "customer") continue;
    const fromCustomer = latestFromCustomer.get(m.conversationId);
    if (!fromCustomer || m.createdAt > fromCustomer.createdAt) latestFromCustomer.set(m.conversationId, m);
  }
  return rows.map((c) => {
    const last = latest.get(c.id);
    const preview = latestFromCustomer.get(c.id) ?? last;
    return {
      id: c.id,
      state: inboxState(c),
      contactName: people.find((p) => p.id === c.contactId)?.displayName ?? null,
      locationName: places.find((l) => l.id === c.locationId)?.name ?? "",
      channel: c.channel,
      lastMessage: preview?.content ?? null,
      lastMessageAt: last?.createdAt ?? c.lastMessageAt,
    };
  });
}

/** Waiting conversations first (longest wait first), then the rest by most recent message. */
export async function listInbox(db: ScopedDb): Promise<InboxItem[]> {
  const items = await toItems(db, await db.select(conversations, eq(conversations.isTest, false)));
  return items.sort((a, b) => {
    const byState = STATE_ORDER[a.state] - STATE_ORDER[b.state];
    if (byState) return byState;
    const ta = a.lastMessageAt?.getTime() ?? 0;
    const tb = b.lastMessageAt?.getTime() ?? 0;
    return a.state === "waiting" ? ta - tb : tb - ta;
  });
}

export async function countWaiting(db: ScopedDb): Promise<number> {
  const rows = await db.select(
    conversations,
    and(eq(conversations.isTest, false), eq(conversations.status, "pending_human")),
  );
  return rows.length;
}

export async function getInboxConversation(
  db: ScopedDb,
  id: string,
): Promise<{ item: InboxItem; messages: TestChatMessage[] } | null> {
  const [conversation] = await db.select(
    conversations,
    and(eq(conversations.id, id), eq(conversations.isTest, false)),
  );
  if (!conversation) return null;
  const [item] = await toItems(db, [conversation]);
  return item ? { item, messages: await listChatMessages(db, id) } : null;
}

export const staffReplySchema = z.string().trim().min(1).max(2000);

async function conversationOrThrow(db: ScopedDb, id: string) {
  const [conversation] = await db.select(
    conversations,
    and(eq(conversations.id, id), eq(conversations.isTest, false)),
  );
  if (!conversation) throw new InboxError("not_found");
  return conversation;
}

export class InboxError extends Error {
  constructor(
    readonly code: "not_found" | "closed" | "window_closed" | "not_connected" | "send_failed",
    options?: ErrorOptions,
  ) {
    super(code, options);
  }
}

/**
 * A person answers. Answering is taking over: the assistant stays silent in this conversation
 * until it is handed back.
 */
export async function replyAsStaff(
  db: ScopedDb,
  input: { conversationId: string; userId: string; text: string },
  now: Date = new Date(),
): Promise<{ messageId: string; text: string; target: WhatsAppTarget | null }> {
  const conversation = await conversationOrThrow(db, input.conversationId);
  if (conversation.status === "closed") throw new InboxError("closed");
  const text = maskPii(staffReplySchema.parse(input.text)).text;
  // Refuse before storing anything a WhatsApp customer would never receive
  let target: WhatsAppTarget | null;
  try {
    target = await whatsappTarget(db, conversation.id);
    if (target) assertWindowOpen(target, now);
  } catch (e) {
    if (e instanceof DeliveryError)
      throw new InboxError(e.code === "window_closed" ? "window_closed" : "not_connected");
    throw e;
  }
  const [message] = await db.insert(messages, {
    conversationId: conversation.id,
    role: "staff",
    content: text,
    channel: conversation.channel,
    // Web chat delivers by the visitor's page polling; WhatsApp is sent after the commit
    status: target ? "queued" : "sent",
    handledBy: "human",
    authorUserId: input.userId,
    createdAt: now,
  });
  if (!message) throw new Error("insert returned no row");
  await db.update(
    conversations,
    { handledBy: "human", status: "open", assignedUserId: input.userId, lastMessageAt: now },
    eq(conversations.id, conversation.id),
  );
  await recordEvent(
    db,
    { type: "staff_replied", locationId: conversation.locationId, conversationId: conversation.id },
    now,
  );
  return { messageId: message.id, text, target };
}

/** Stores a staff reply, then delivers it on its channel outside the transaction. */
export async function sendStaffReply(
  ctx: TenantContext,
  input: { conversationId: string; userId: string; text: string },
  deps: { db?: Database; send?: typeof sendWhatsAppText } = {},
): Promise<void> {
  const database = deps.db ?? getDb();
  const { messageId, text, target } = await withTenant(ctx, (db) => replyAsStaff(db, input), database);
  if (!target) return;
  try {
    const sent = await (deps.send ?? sendWhatsAppText)(target.credentials, { to: target.to, text });
    await withTenant(ctx, (db) => markSent(db, messageId, sent.messageId), database);
  } catch (e) {
    await withTenant(ctx, (db) => markFailed(db, messageId), database);
    throw new InboxError("send_failed", { cause: e });
  }
}

export async function takeOver(db: ScopedDb, input: { conversationId: string; userId: string }) {
  const conversation = await conversationOrThrow(db, input.conversationId);
  await db.update(
    conversations,
    {
      handledBy: "human",
      status: conversation.status === "closed" ? "open" : conversation.status,
      assignedUserId: input.userId,
    },
    eq(conversations.id, conversation.id),
  );
  await recordEvent(db, {
    type: "conversation_taken_over",
    locationId: conversation.locationId,
    conversationId: conversation.id,
  });
}

/** The assistant answers again from the next customer message on. */
export async function handBackToAssistant(db: ScopedDb, conversationId: string) {
  const conversation = await conversationOrThrow(db, conversationId);
  await db.update(
    conversations,
    { handledBy: "ai", status: "open", assignedUserId: null },
    eq(conversations.id, conversation.id),
  );
  await recordEvent(db, {
    type: "conversation_returned_to_ai",
    locationId: conversation.locationId,
    conversationId: conversation.id,
  });
}

/** Marker message shown to both sides where a conversation was closed. */
export const CONVERSATION_CLOSED = "conversation_closed";

/**
 * Closes the conversation and leaves a marker in the thread. The customer keeps seeing the
 * history; writing again reopens the same conversation (see findVisitorConversation).
 */
export async function closeConversation(db: ScopedDb, conversationId: string) {
  const conversation = await conversationOrThrow(db, conversationId);
  if (conversation.status === "closed") return;
  const now = new Date();
  await db.insert(messages, {
    conversationId: conversation.id,
    role: "system",
    content: CONVERSATION_CLOSED,
    channel: conversation.channel,
    status: "sent",
    createdAt: now,
  });
  await db.update(conversations, { status: "closed", closedAt: now }, eq(conversations.id, conversation.id));
}
