import type { Queryable } from "@ai-asistan/db";
import { prospects, sectorTemplates } from "@ai-asistan/db/schema";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { readGoogleProfile, type GoogleProfile } from "../growth/google-profile";
import { mysteryTestSchema, websiteScanSchema, type MysteryTest, type WebsiteScan } from "./assessment";

export const PROSPECT_STATUSES = ["reached", "trial", "paid", "lost"] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

/** Public business contact details only: no personal data about owners or staff. */
export const prospectInputSchema = z.object({
  businessName: z.string().trim().min(2).max(200),
  sectorTemplateId: z.uuid(),
  city: optionalText(80),
  district: optionalText(80),
  publicPhone: optionalText(40),
  website: optionalText(300),
  source: optionalText(80),
  notes: optionalText(2000),
  googlePlaceId: optionalText(300),
});
export type ProspectInput = z.input<typeof prospectInputSchema>;

/** Founder's pipeline: call inside withSystemAccess(). Returns null for a duplicate Google place. */
export async function createProspect(tx: Queryable, input: z.output<typeof prospectInputSchema>) {
  const [template] = await tx
    .select({ sector: sectorTemplates.sector, groupId: sectorTemplates.sectorGroupId })
    .from(sectorTemplates)
    .where(eq(sectorTemplates.id, input.sectorTemplateId));
  if (!template) throw new Error("unknown sector template");

  const [row] = await tx
    .insert(prospects)
    .values({ ...input, sector: template.sector, sectorGroupId: template.groupId })
    .onConflictDoNothing({ target: prospects.googlePlaceId })
    .returning();
  return row ?? null;
}

export async function listProspects(tx: Queryable) {
  return tx
    .select({
      id: prospects.id,
      businessName: prospects.businessName,
      sector: prospects.sector,
      sectorTemplateId: prospects.sectorTemplateId,
      city: prospects.city,
      district: prospects.district,
      publicPhone: prospects.publicPhone,
      website: prospects.website,
      source: prospects.source,
      status: prospects.status,
      statusChangedAt: prospects.statusChangedAt,
      googlePlaceId: prospects.googlePlaceId,
      templateName: sectorTemplates.name,
    })
    .from(prospects)
    .leftJoin(sectorTemplates, eq(sectorTemplates.id, prospects.sectorTemplateId))
    .orderBy(desc(prospects.statusChangedAt));
}

export async function getProspect(tx: Queryable, id: string) {
  const [row] = await tx.select().from(prospects).where(eq(prospects.id, id));
  return row ?? null;
}

export async function setProspectStatus(tx: Queryable, id: string, status: ProspectStatus): Promise<boolean> {
  const rows = await tx
    .update(prospects)
    .set({ status, statusChangedAt: new Date() })
    .where(eq(prospects.id, id))
    .returning({ id: prospects.id });
  return rows.length > 0;
}

export async function deleteProspect(tx: Queryable, id: string): Promise<boolean> {
  const rows = await tx.delete(prospects).where(eq(prospects.id, id)).returning({ id: prospects.id });
  return rows.length > 0;
}

/** Google place ids already in the pipeline, so search results can show "already tracked". */
export async function trackedPlaceIds(tx: Queryable): Promise<Set<string>> {
  const rows = await tx.select({ id: prospects.googlePlaceId }).from(prospects);
  return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}

/** website null = the business has no website (a gap in itself); the old scan is dropped. */
export async function saveWebsiteScan(
  tx: Queryable,
  id: string,
  website: string | null,
  scan: WebsiteScan | null,
): Promise<void> {
  await tx.update(prospects).set({ website, websiteScan: scan }).where(eq(prospects.id, id));
}

export async function saveMysteryTest(tx: Queryable, id: string, test: MysteryTest | null): Promise<void> {
  await tx.update(prospects).set({ mysteryTest: test }).where(eq(prospects.id, id));
}

export async function saveProspectGoogleProfile(
  tx: Queryable,
  id: string,
  profile: GoogleProfile | null,
): Promise<void> {
  await tx.update(prospects).set({ googleProfile: profile }).where(eq(prospects.id, id));
}

/** Stored assessment, re-validated: jsonb columns are only as trustworthy as the last writer. */
export function readAssessment(
  row: { websiteScan: unknown; mysteryTest: unknown; googleProfile?: unknown },
  now: Date = new Date(),
): {
  scan: WebsiteScan | null;
  mystery: MysteryTest | null;
  google: GoogleProfile | null;
} {
  const scan = websiteScanSchema.safeParse(row.websiteScan);
  const mystery = mysteryTestSchema.safeParse(row.mysteryTest);
  return {
    scan: scan.success ? scan.data : null,
    mystery: mystery.success ? mystery.data : null,
    // Google's terms allow caching for 30 days; older snapshots are not shown
    google: readGoogleProfile(row.googleProfile, now),
  };
}
