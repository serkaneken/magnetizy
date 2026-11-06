"use server";

import { withTenant } from "@ai-asistan/db";
import { referralProgramSchema, saveReferralProgram } from "@ai-asistan/engines/messaging";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireOrganizationManager } from "@/lib/session";

const input = z.object({ locale: z.enum(LOCALES), program: referralProgramSchema.nullable() });

/** Turns "bring a friend" on with the two rewards, or off (null). Owners and admins only. */
export async function saveReferralProgramAction(
  raw: z.input<typeof input>,
): Promise<{ ok: true } | { error: "invalid" }> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: "invalid" };
  const { tenant } = await requireOrganizationManager(parsed.data.locale);
  await withTenant(tenant, (db) => saveReferralProgram(db, parsed.data.program));
  refresh();
  return { ok: true };
}
