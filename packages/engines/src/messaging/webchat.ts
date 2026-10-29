import {
  getDb,
  tenantForRoute,
  withTenant,
  type ChannelRoute,
  type Database,
  type ScopedDb,
} from "@ai-asistan/db";
import { channelConnections } from "@ai-asistan/db/schema";
import { and, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { loadReplyContext, type ReplyContext } from "./context";
import { findContact, findThread, handleInbound } from "./inbound";
import type { ReplyDeps } from "./reply";
import { listChatMessages, type TestChatMessage } from "./test-chat";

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

export async function listVisitorMessages(
  route: ChannelRoute,
  visitorId: string,
  database: Database = getDb(),
): Promise<TestChatMessage[]> {
  return withTenant(
    tenantForRoute(route),
    async (db) => {
      const contact = await findContact(db, { kind: "visitor", visitorId }, false);
      const conversation = contact
        ? await findThread(db, route, { contactId: contact.id, channel: "webchat" }, false)
        : null;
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
  const result = await handleInbound(
    route,
    {
      channel: "webchat",
      contact: { kind: "visitor", visitorId: input.visitorId },
      message: input.message,
      locale: input.locale,
    },
    deps,
  );
  return result.messages;
}
