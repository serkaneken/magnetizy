import type { Queryable } from "@ai-asistan/db";
import {
  businessProfiles,
  catalogItems,
  channelConnections,
  locations,
  organizations,
  prospects,
  sectorTemplates,
} from "@ai-asistan/db/schema";
import { parsePriceToMinor } from "@ai-asistan/shared";
import { and, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { newWebchatKey } from "../messaging/webchat";
import { bookingUrlSchema, DEFAULT_WORKING_HOURS, toWeeklyHours } from "../onboarding/schemas";

/**
 * Sales demo: a real but member-less business built from what the founder saw on the
 * prospect's Instagram, so the visit can open with "I made this for you". It runs on the
 * same hosted page and reply pipeline as a paying customer, and is excluded from metrics.
 */

export const brandColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Readable text color on top of the brand color. */
export function brandForeground(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r ?? 0) + 0.7152 * lin(g ?? 0) + 0.0722 * lin(b ?? 0);
  return luminance > 0.45 ? "#111111" : "#ffffff";
}

const SAMPLE_SERVICES: { match: RegExp; services: string[] }[] = [
  {
    match: /spor|fitness|gym|pilates|yoga/i,
    services: ["Aylık üyelik", "3 aylık üyelik", "Kişisel antrenman (PT)", "Ücretsiz deneme dersi"],
  },
  { match: /kuaför|berber|güzellik|salon/i, services: ["Saç kesimi", "Fön", "Boya", "Sakal tıraşı"] },
  {
    match: /klinik|diş|veteriner|fizyoterapi|sağlık/i,
    services: ["Muayene", "Kontrol", "Tedavi planı görüşmesi"],
  },
  { match: /oto|servis|araç|lastik/i, services: ["Periyodik bakım", "Yağ değişimi", "Arıza tespiti"] },
  { match: /restoran|kafe|pastane|çiçek/i, services: ["Rezervasyon", "Paket servis", "Özel gün siparişi"] },
];

/** Starting point for the demo's price list; the founder edits it to match the prospect. */
export function sampleServices(sector: string): string[] {
  return SAMPLE_SERVICES.find((s) => s.match.test(sector))?.services ?? ["Ön görüşme", "Hizmet"];
}

export const demoInputSchema = z.object({
  prospectId: z.uuid(),
  businessName: z.string().trim().min(2).max(120),
  sectorTemplateId: z.uuid(),
  brandColor: brandColorSchema,
  about: z.string().trim().max(400).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  /** The prospect's own booking page, if they use a booking system (null once parsed as empty) */
  bookingUrl: bookingUrlSchema.nullish(),
  services: z
    .array(z.object({ name: z.string().trim().min(1).max(120), price: z.string().trim().max(20) }))
    .min(1)
    .max(30),
});
export type DemoInput = z.input<typeof demoInputSchema>;

export class DemoError extends Error {
  constructor(readonly code: "already_customer") {
    super(code);
  }
}

/**
 * Builds (or rebuilds) the prospect's demo. Runs with system access: the demo has no members,
 * so there is no tenant context to act in. Returns the hosted page key.
 */
export async function createDemo(
  tx: Queryable,
  raw: DemoInput,
): Promise<{ organizationId: string; webchatKey: string }> {
  const input = demoInputSchema.parse(raw);
  const [prospect] = await tx.select().from(prospects).where(eq(prospects.id, input.prospectId));
  if (!prospect) throw new Error("unknown prospect");
  // Once the owner took the demo over, it is their business: no second demo, no rebuild over it
  if (prospect.organizationId) throw new DemoError("already_customer");
  const [template] = await tx
    .select({ id: sectorTemplates.id })
    .from(sectorTemplates)
    .where(eq(sectorTemplates.id, input.sectorTemplateId));
  if (!template) throw new Error("unknown sector template");

  // Rebuilding replaces the previous demo entirely (its page link changes)
  if (prospect.demoOrganizationId) {
    // Only ever a demo: a real customer's business is never deleted here, whatever the pointer says
    await tx
      .delete(organizations)
      .where(and(eq(organizations.id, prospect.demoOrganizationId), eq(organizations.isDemo, true)));
  }

  const [org] = await tx
    .insert(organizations)
    .values({ name: input.businessName, slug: `demo-${randomBytes(6).toString("hex")}`, isDemo: true })
    .returning({ id: organizations.id });
  if (!org) throw new Error("insert returned no row");
  const organizationId = org.id;

  const [location] = await tx
    .insert(locations)
    .values({
      organizationId,
      name: "Ana şube",
      address: input.address || null,
      city: input.city || null,
      phone: input.phone || null,
      workingHours: toWeeklyHours(DEFAULT_WORKING_HOURS),
    })
    .returning({ id: locations.id });
  if (!location) throw new Error("insert returned no row");

  await tx.insert(businessProfiles).values({
    organizationId,
    sectorTemplateId: template.id,
    displayName: input.businessName,
    tone: "friendly",
    about: input.about || null,
    brandColor: input.brandColor.toLowerCase(),
    bookingUrl: input.bookingUrl ?? null,
  });

  const base = Date.now();
  await tx.insert(catalogItems).values(
    input.services.map((s, i) => ({
      organizationId,
      name: s.name,
      // Unparseable prices are left empty: the assistant then hands price questions over
      priceMinor: s.price ? parsePriceToMinor(s.price) : null,
      createdAt: new Date(base + i),
    })),
  );

  const webchatKey = newWebchatKey();
  await tx.insert(channelConnections).values({
    organizationId,
    locationId: location.id,
    channel: "webchat",
    externalId: webchatKey,
    displayName: "Demo",
    status: "active",
  });

  await tx.update(prospects).set({ demoOrganizationId: organizationId }).where(eq(prospects.id, prospect.id));
  return { organizationId, webchatKey };
}

/** The demo's hosted page key, if the prospect has a demo. */
export async function getDemoKey(tx: Queryable, demoOrganizationId: string | null): Promise<string | null> {
  if (!demoOrganizationId) return null;
  const [row] = await tx
    .select({ key: channelConnections.externalId })
    .from(channelConnections)
    .where(eq(channelConnections.organizationId, demoOrganizationId));
  return row?.key ?? null;
}
