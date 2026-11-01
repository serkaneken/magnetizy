import type { ScopedDb } from "@ai-asistan/db";
import { contacts, conversations, messages } from "@ai-asistan/db/schema";
import { and, eq } from "drizzle-orm";
import type { ChatTurn, ReplyDecision } from "./reply";

/**
 * The owner's "try your assistant" chat. Stored like a real webchat conversation so the
 * same pipeline runs, but flagged isTest so it stays out of the inbox and the reports.
 */
export async function getOrCreateTestConversation(db: ScopedDb, locationId: string) {
  const existing = await db.select(
    conversations,
    and(eq(conversations.isTest, true), eq(conversations.locationId, locationId)),
  );
  const latest = existing.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return latest ?? startNewTestConversation(db, locationId);
}

export interface StoredDecision {
  action: ReplyDecision["action"];
  reason: ReplyDecision["reason"];
  detail: string | null;
  sources: ReplyDecision["sources"];
  /** What the business would see as a request; no phone number, this is shown in chats */
  booking?: { summary: string; startsAt: string; valueMinor: number | null } | null;
  /** The reply moved on without this fact; it shows up in the owner's "couldn't answer" list */
  missingInfo?: string | null;
}

export interface TestChatMessage {
  id: string;
  /** staff = a person at the business answered from the inbox; system = a marker such as "closed" */
  role: "customer" | "assistant" | "staff" | "system";
  content: string;
  decision: StoredDecision | null;
}

export async function listChatMessages(db: ScopedDb, conversationId: string): Promise<TestChatMessage[]> {
  const rows = await db.select(messages, eq(messages.conversationId, conversationId));
  return rows
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .flatMap((m) => {
      if (m.role !== "customer" && m.role !== "assistant" && m.role !== "staff" && m.role !== "system")
        return [];
      const decision = m.toolCalls?.find((c) => c.name === "reply_decision")?.input as
        StoredDecision | undefined;
      return [{ id: m.id, role: m.role, content: m.content, decision: decision ?? null }];
    });
}

/** For the model, the business speaks with one voice: staff replies count as its own. Markers are left out. */
export function toHistory(chat: TestChatMessage[]): ChatTurn[] {
  return chat
    .filter((m) => m.role !== "system")
    .map(({ role, content }) => ({ role: role === "customer" ? "customer" : "assistant", content }));
}

/** Stores the (masked) customer message and the assistant's answer with the guardrail decision. */
export interface ExchangeOptions {
  channel?: "webchat" | "whatsapp";
  /** The provider's id for the customer's message, so retries are recognised. */
  externalMessageId?: string;
  /** "queued" until the channel confirms delivery; web chat shows replies as soon as stored. */
  assistantStatus?: "sent" | "queued";
}

/**
 * Stores the (masked) customer message and the assistant's answer with the guardrail decision.
 * Returns the assistant message's id, for the channel to deliver and update.
 */
export async function recordExchange(
  db: ScopedDb,
  conversationId: string,
  decision: ReplyDecision,
  { channel = "webchat", externalMessageId, assistantStatus = "sent" }: ExchangeOptions = {},
): Promise<string> {
  const now = Date.now();
  const stored: StoredDecision = {
    action: decision.action,
    reason: decision.reason,
    detail: decision.detail,
    sources: decision.sources,
    missingInfo: decision.missingInfo,
    booking: decision.booking && {
      summary: decision.booking.summary,
      startsAt: decision.booking.startsAt.toISOString(),
      valueMinor: decision.booking.valueMinor,
    },
  };
  const inserted = await db.insert(messages, [
    {
      conversationId,
      role: "customer",
      content: decision.customerMessage,
      channel,
      externalMessageId: externalMessageId ?? null,
      status: "received",
      createdAt: new Date(now),
    },
    {
      conversationId,
      role: "assistant",
      content: decision.text,
      channel,
      status: assistantStatus,
      handledBy: "ai",
      intent: decision.intent,
      confidence: decision.confidence,
      toolCalls: [{ name: "reply_decision", input: stored }],
      // One statement shares now(); keep the answer after the question
      createdAt: new Date(now + 1),
    },
  ]);
  await db.update(
    conversations,
    { lastMessageAt: new Date(now + 1), lastInboundAt: new Date(now) },
    eq(conversations.id, conversationId),
  );
  const reply = inserted.find((m) => m.role === "assistant");
  if (!reply) throw new Error("insert returned no assistant message");
  return reply.id;
}

/** Starts over with an empty test conversation; earlier ones are kept (they count as "tried"). */
export async function startNewTestConversation(db: ScopedDb, locationId: string) {
  const [contact] = await db.insert(contacts, { displayName: "Test" });
  if (!contact) throw new Error("insert returned no row");
  const [conversation] = await db.insert(conversations, {
    contactId: contact.id,
    locationId,
    channel: "webchat",
    isTest: true,
  });
  if (!conversation) throw new Error("insert returned no row");
  return conversation;
}
