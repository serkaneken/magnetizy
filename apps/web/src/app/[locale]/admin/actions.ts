"use server";

import { withSystemAccess } from "@ai-asistan/db";
import { createPasswordReset } from "@ai-asistan/engines/founder";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { requireFounder } from "@/lib/session";

/** A one-time "set a new password" link for a customer who forgot theirs; sent on WhatsApp. */
export async function createResetLinkAction(rawLocale: string, rawUserId: string): Promise<{ url: string }> {
  const locale = z.enum(LOCALES).parse(rawLocale);
  const session = await requireFounder(locale);
  const userId = z.uuid().parse(rawUserId);
  const token = await withSystemAccess(
    "founder support: password reset link for a customer",
    (tx) => createPasswordReset(tx, { userId, createdByUserId: session.user.id }),
    { actorUserId: session.user.id, metadata: { userId } },
  );
  return {
    url: `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/${locale}/reset-password/${token}`,
  };
}
