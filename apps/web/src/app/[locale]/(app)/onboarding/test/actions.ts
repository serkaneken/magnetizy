"use server";

import { getEmbeddingProvider, getReplyModel, type PiiKind } from "@ai-asistan/ai";
import { withTenant } from "@ai-asistan/db";
import {
  getOrCreateTestConversation,
  listChatMessages,
  recordExchange,
  replyToCustomer,
  startNewTestConversation,
  toHistory,
  type TestChatMessage,
} from "@ai-asistan/engines/messaging";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { requireOrganizationManager } from "@/lib/session";

const localeSchema = z.enum(LOCALES);
const messageSchema = z.string().trim().min(1).max(1000);

export type TestChatResult =
  { messages: TestChatMessage[]; pii: PiiKind[] } | { error: "invalid" | "no_location" };

// Server Actions can't read the route's locale; the client passes it in
export async function sendTestMessageAction(rawLocale: string, text: string): Promise<TestChatResult> {
  const locale = localeSchema.parse(rawLocale);
  const { tenant } = await requireOrganizationManager(locale);
  const parsed = messageSchema.safeParse(text);
  if (!parsed.success) return { error: "invalid" };

  // 1. Read (short transaction)
  const prepared = await withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    if (!location) return null;
    const conversation = await getOrCreateTestConversation(db, location.id);
    return {
      locationId: location.id,
      conversationId: conversation.id,
      chat: await listChatMessages(db, conversation.id),
    };
  });
  if (!prepared) return { error: "no_location" };

  // 2. Model and embedding calls run outside any transaction
  const decision = await replyToCustomer(
    tenant,
    { locationId: prepared.locationId, message: parsed.data, history: toHistory(prepared.chat), locale },
    { model: getReplyModel(), embedder: getEmbeddingProvider() },
  );

  // 3. Write (new short transaction)
  const messages = await withTenant(tenant, async (db) => {
    await recordExchange(db, prepared.conversationId, decision);
    return listChatMessages(db, prepared.conversationId);
  });
  return { messages, pii: decision.pii };
}

export async function newTestChatAction(rawLocale: string): Promise<TestChatResult> {
  const { tenant } = await requireOrganizationManager(localeSchema.parse(rawLocale));
  return withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    if (!location) return { error: "no_location" as const };
    await startNewTestConversation(db, location.id);
    return { messages: [], pii: [] };
  });
}
