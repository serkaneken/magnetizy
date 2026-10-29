"use server";

import { withTenant } from "@ai-asistan/db";
import {
  closeConversation,
  handBackToAssistant,
  InboxError,
  replyAsStaff,
  staffReplySchema,
  takeOver,
} from "@ai-asistan/engines/messaging";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireOrganization } from "@/lib/session";

// Any member may work the inbox; RLS limits location staff to their own locations.

export type InboxActionResult = { ok: true } | { error: "invalid" | "not_found" | "closed" };

const input = z.object({ locale: z.enum(LOCALES), conversationId: z.uuid() });

async function run(
  raw: { locale: string; conversationId: string },
  fn: (args: {
    conversationId: string;
    userId: string;
    tenant: Awaited<ReturnType<typeof requireOrganization>>["tenant"];
  }) => Promise<void>,
): Promise<InboxActionResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "invalid" };
  const { tenant, session } = await requireOrganization(parsed.data.locale);
  try {
    await fn({ conversationId: parsed.data.conversationId, userId: session.user.id, tenant });
  } catch (e) {
    if (e instanceof InboxError) return { error: e.code };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function replyAction(
  locale: string,
  conversationId: string,
  text: string,
): Promise<InboxActionResult> {
  const message = staffReplySchema.safeParse(text);
  if (!message.success) return { error: "invalid" };
  return run({ locale, conversationId }, ({ tenant, userId }) =>
    withTenant(tenant, (db) => replyAsStaff(db, { conversationId, userId, text: message.data })),
  );
}

export async function takeOverAction(locale: string, conversationId: string): Promise<InboxActionResult> {
  return run({ locale, conversationId }, ({ tenant, userId }) =>
    withTenant(tenant, (db) => takeOver(db, { conversationId, userId })),
  );
}

export async function handBackAction(locale: string, conversationId: string): Promise<InboxActionResult> {
  return run({ locale, conversationId }, ({ tenant }) =>
    withTenant(tenant, (db) => handBackToAssistant(db, conversationId)),
  );
}

export async function closeAction(locale: string, conversationId: string): Promise<InboxActionResult> {
  return run({ locale, conversationId }, ({ tenant }) =>
    withTenant(tenant, (db) => closeConversation(db, conversationId)),
  );
}
