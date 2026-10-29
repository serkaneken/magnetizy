import { maskPii } from "@ai-asistan/ai";
import {
  getDb,
  tenantForRoute,
  withTenant,
  type ChannelRoute,
  type Database,
  type ScopedDb,
} from "@ai-asistan/db";
import { channelConnections, contacts, conversations, messages } from "@ai-asistan/db/schema";
import { and, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { recordEvent } from "../metrics/events";
import { loadReplyContext, type ReplyContext } from "./context";
import { replyToCustomer, type ReplyDeps } from "./reply";
import { listChatMessages, recordExchange, toHistory, type TestChatMessage } from "./test-chat";

/** Public key in the embed snippet and the hosted page URL; unguessable, so it also routes. */
export function newWebchatKey(): string {
  return randomBytes(18).toString("base64url");
}

export const webchatKeySchema = z.string().regex(/^[A-Za-z0-9_-]{24}$/);
/** Random id the visitor's browser keeps, so a returning visitor continues the same chat. */
export const visitorIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
export const webchatMessageSchema = z.string().trim().min(1).max(1000);

export async function getWebchatConnection(db: ScopedDb, locationId: string) {
  const [row] = await db.select(
    channelConnections,
    and(eq(channelConnections.channel, "webchat"), eq(channelConnections.locationId, locationId)),
  );
  return row ?? null;
}

/** One web chat per location; calling it again returns the existing one. */
export async function ensureWebchatConnection(db: ScopedDb, locationId: string) {
  const existing = await getWebchatConnection(db, locationId);
  if (existing) return existing;
  const [row] = await db.insert(channelConnections, {
    locationId,
    channel: "webchat",
    externalId: newWebchatKey(),
    displayName: "Web",
    status: "active",
  });
  if (!row) throw new Error("insert returned no row");
  return row;
}

/** Everything the public business page shows: the same structured data the assistant answers from. */
export async function loadPublicPage(
  route: ChannelRoute,
  database: Database = getDb(),
): Promise<ReplyContext | null> {
  return withTenant(tenantForRoute(route), (db, tx) => loadReplyContext(db, tx, route.locationId), database);
}

async function findVisitorConversation(
  db: ScopedDb,
  route: ChannelRoute,
  visitorId: string,
  create: boolean,
) {
  const [contact] = await db.select(contacts, eq(contacts.webchatVisitorId, visitorId));
  if (!contact && !create) return null;
  const visitor = contact ?? (await db.insert(contacts, { webchatVisitorId: visitorId }))[0];
  if (!visitor) throw new Error("insert returned no row");

  // One thread per customer and location, like WhatsApp: a closed conversation stays visible
  // and reopens when the customer writes again, instead of starting a new one in the inbox
  const existing = await db.select(
    conversations,
    and(
      eq(conversations.contactId, visitor.id),
      eq(conversations.locationId, route.locationId),
      eq(conversations.isTest, false),
    ),
  );
  const latest = existing.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (latest?.status === "closed" && create) {
    const [reopened] = await db.update(
      conversations,
      { status: "open", handledBy: "ai", assignedUserId: null, closedAt: null },
      eq(conversations.id, latest.id),
    );
    return reopened ?? latest;
  }
  if (latest || !create) return latest ?? null;
  const [conversation] = await db.insert(conversations, {
    contactId: visitor.id,
    locationId: route.locationId,
    channel: "webchat",
    channelConnectionId: route.connectionId,
  });
  if (!conversation) throw new Error("insert returned no row");
  return conversation;
}

export async function listVisitorMessages(
  route: ChannelRoute,
  visitorId: string,
  database: Database = getDb(),
): Promise<TestChatMessage[]> {
  return withTenant(
    tenantForRoute(route),
    async (db) => {
      const conversation = await findVisitorConversation(db, route, visitorId, false);
      return conversation ? listChatMessages(db, conversation.id) : [];
    },
    database,
  );
}

/**
 * A message from a website visitor. While a person at the business has taken over, the
 * assistant stays silent and the message only waits in the inbox.
 */
export async function handleWebchatMessage(
  route: ChannelRoute,
  input: { visitorId: string; message: string; locale?: "tr" | "en" },
  deps: ReplyDeps,
): Promise<TestChatMessage[]> {
  const ctx = tenantForRoute(route);
  const database = deps.db ?? getDb();

  const prepared = await withTenant(
    ctx,
    async (db) => {
      const conversation = await findVisitorConversation(db, route, input.visitorId, true);
      if (!conversation) throw new Error("conversation not created");
      return { conversation, chat: await listChatMessages(db, conversation.id) };
    },
    database,
  );

  if (prepared.conversation.handledBy === "human") {
    return withTenant(
      ctx,
      async (db) => {
        // Message times all come from the app clock: mixing in the database's now() can order
        // a reply before the question when the two clocks differ by a few milliseconds
        await db.insert(messages, {
          conversationId: prepared.conversation.id,
          role: "customer",
          content: maskPii(input.message).text,
          channel: "webchat",
          status: "received",
          createdAt: new Date(),
        });
        await recordEvent(db, {
          type: "message_received",
          locationId: route.locationId,
          conversationId: prepared.conversation.id,
          contactId: prepared.conversation.contactId,
          properties: { channel: "webchat", handledBy: "human" },
        });
        return listChatMessages(db, prepared.conversation.id);
      },
      database,
    );
  }

  const decision = await replyToCustomer(
    ctx,
    {
      locationId: route.locationId,
      message: input.message,
      history: toHistory(prepared.chat),
      locale: input.locale,
    },
    deps,
  );

  return withTenant(
    ctx,
    async (db) => {
      await recordExchange(db, prepared.conversation.id, decision);
      const event = {
        locationId: route.locationId,
        conversationId: prepared.conversation.id,
        contactId: prepared.conversation.contactId,
      };
      await recordEvent(db, { ...event, type: "message_received", properties: { channel: "webchat" } });
      await recordEvent(db, {
        ...event,
        type: decision.action === "reply" ? "ai_replied" : "handed_off",
        properties: { intent: decision.intent, reason: decision.reason },
      });
      if (decision.action === "handoff") {
        // The business answers from here on; the assistant stays quiet in this conversation
        await db.update(
          conversations,
          { handledBy: "human", status: "pending_human" },
          eq(conversations.id, prepared.conversation.id),
        );
      }
      return listChatMessages(db, prepared.conversation.id);
    },
    database,
  );
}
