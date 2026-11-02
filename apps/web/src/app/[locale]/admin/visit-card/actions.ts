"use server";

import { withSystemAccess } from "@ai-asistan/db";
import { sectorTemplates } from "@ai-asistan/db/schema";
import {
  createDemo,
  DemoError,
  createHandover,
  HandoverError,
  demoInputSchema,
  getProspect,
  PlacesError,
  saveProspectGoogleProfile,
  mysteryTestSchema,
  saveMysteryTest,
  saveWebsiteScan,
  scanWebsite,
} from "@ai-asistan/engines/founder";
import { fetchGoogleProfile } from "@ai-asistan/engines/growth";
import { urlSourceSchema } from "@ai-asistan/engines/knowledge";
import { eq } from "drizzle-orm";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { qrSvg } from "@/lib/qr";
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

export type DemoActionResult = { key: string } | { error: "invalid" | "already_customer" };

/** Builds the prospect's demo business and returns its hosted page key. */
export async function createDemoAction(rawLocale: string, input: unknown): Promise<DemoActionResult> {
  const session = await requireFounder(localeSchema.parse(rawLocale));
  const parsed = demoInputSchema.safeParse(input);
  if (!parsed.success) return { error: "invalid" };
  let webchatKey: string;
  try {
    ({ webchatKey } = await withSystemAccess(
      "founder visit card: build sales demo",
      (tx) => createDemo(tx, parsed.data),
      {
        actorUserId: session.user.id,
        metadata: { prospectId: parsed.data.prospectId },
      },
    ));
  } catch (e) {
    if (e instanceof DemoError) return { error: e.code };
    throw e;
  }
  refresh();
  return { key: webchatKey };
}

export type GoogleCheckResult =
  { ok: true } | { error: "not_configured" | "request_failed" | "not_found" | "no_area" };

/** Fetches the prospect's Google listing and nearby competitors; Google calls run outside the transaction. */
export async function checkProspectGoogleAction(
  rawLocale: string,
  prospectId: string,
): Promise<GoogleCheckResult> {
  const session = await requireFounder(localeSchema.parse(rawLocale));
  const id = idSchema.parse(prospectId);
  const target = await withSystemAccess(
    "founder visit card: read prospect for Google check",
    async (tx) => {
      const prospect = await getProspect(tx, id);
      if (!prospect?.sectorTemplateId) return null;
      const [template] = await tx
        .select({ sector: sectorTemplates.sector })
        .from(sectorTemplates)
        .where(eq(sectorTemplates.id, prospect.sectorTemplateId));
      return template ? { prospect, sector: template.sector } : null;
    },
    { actorUserId: session.user.id },
  );
  if (!target) return { error: "not_found" };

  // Competitors only mean something nearby: without a district or city there is no fair comparison
  const area = [target.prospect.district, target.prospect.city].filter(Boolean).join(" ");
  if (!area) return { error: "no_area" };
  let profile;
  try {
    profile = await fetchGoogleProfile({
      placeId: target.prospect.googlePlaceId,
      businessName: target.prospect.businessName,
      sector: target.sector,
      area,
    });
  } catch (e) {
    if (e instanceof PlacesError) return { error: e.code };
    throw e;
  }
  if (!profile) return { error: "not_found" };

  await withSystemAccess(
    "founder visit card: save Google profile",
    (tx) => saveProspectGoogleProfile(tx, id, profile),
    {
      actorUserId: session.user.id,
      metadata: { prospectId: id },
    },
  );
  refresh();
  return { ok: true };
}

export type HandoverActionResult = { url: string; qr: string } | { error: "no_demo" };

/** A one-time link (and QR) that turns the prospect's demo into their own account. */
export async function createHandoverAction(
  rawLocale: string,
  prospectId: string,
): Promise<HandoverActionResult> {
  const locale = localeSchema.parse(rawLocale);
  const session = await requireFounder(locale);
  const id = idSchema.parse(prospectId);
  let token: string;
  try {
    token = await withSystemAccess(
      "founder visit: hand the demo over to the owner",
      (tx) => createHandover(tx, id),
      {
        actorUserId: session.user.id,
        metadata: { prospectId: id },
      },
    );
  } catch (e) {
    if (e instanceof HandoverError) return { error: "no_demo" };
    throw e;
  }
  const url = `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/${locale}/claim/${token}`;
  return { url, qr: await qrSvg(url) };
}
