"use server";

import { withSystemAccess } from "@ai-asistan/db";
import {
  mysteryTestSchema,
  saveMysteryTest,
  saveWebsiteScan,
  scanWebsite,
} from "@ai-asistan/engines/founder";
import { urlSourceSchema } from "@ai-asistan/engines/knowledge";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireFounder } from "@/lib/session";

const localeSchema = z.enum(LOCALES);
const idSchema = z.uuid();

export type AssessmentActionState = { error: "invalid_url" | "invalid_test" } | null;

/** Scans the prospect's website, or records that it has none when the field is empty. */
export async function scanProspectWebsiteAction(
  rawLocale: string,
  prospectId: string,
  website: string,
): Promise<AssessmentActionState> {
  const session = await requireFounder(localeSchema.parse(rawLocale));
  const id = idSchema.parse(prospectId);
  let url: string | null = null;
  if (website.trim()) {
    // Same public-URL rules as the knowledge base: no internal addresses
    const parsed = urlSourceSchema.safeParse({ url: website });
    if (!parsed.success) return { error: "invalid_url" };
    url = parsed.data.url;
  }
  // The fetch runs outside the audited transaction
  const scan = url ? await scanWebsite(url) : null;
  await withSystemAccess("founder visit card: website scan", (tx) => saveWebsiteScan(tx, id, url, scan), {
    actorUserId: session.user.id,
    metadata: { prospectId: id },
  });
  refresh();
  return null;
}

export async function saveMysteryTestAction(
  rawLocale: string,
  prospectId: string,
  input: unknown,
): Promise<AssessmentActionState> {
  const session = await requireFounder(localeSchema.parse(rawLocale));
  const id = idSchema.parse(prospectId);
  const parsed = input === null ? null : mysteryTestSchema.safeParse(input);
  if (parsed && !parsed.success) return { error: "invalid_test" };
  await withSystemAccess(
    "founder visit card: mystery shopper test",
    (tx) => saveMysteryTest(tx, id, parsed ? parsed.data : null),
    { actorUserId: session.user.id, metadata: { prospectId: id } },
  );
  refresh();
  return null;
}
