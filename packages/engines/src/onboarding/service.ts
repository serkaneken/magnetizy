import { inOrder } from "../in-order";
import type { Queryable, ScopedDb } from "@ai-asistan/db";
import {
  businessProfiles,
  catalogItems,
  channelConnections,
  conversations,
  knowledgeSources,
  locations,
  sectorGroups,
  sectorTemplates,
} from "@ai-asistan/db/schema";
import { and, asc, eq, isNull } from "drizzle-orm";
import { toWeeklyHours, type BusinessDetails } from "./schemas";
import type { OnboardingProgress } from "./steps";

/** Only the messaging engine (Motor 1) ships in the MVP, so only its templates can be chosen. */
export const SELECTABLE_ENGINE = 1;

export interface SelectableSector {
  templateId: string;
  sector: string;
  name: string;
  trialWin: string;
}

export interface SelectableSectorGroup {
  slug: string;
  nameTr: string;
  nameEn: string;
  sectors: SelectableSector[];
}

/** Global catalog read: sector groups with their selectable templates, empty groups left out. */
export async function listSelectableSectors(db: Queryable): Promise<SelectableSectorGroup[]> {
  const rows = await db
    .select({
      slug: sectorGroups.slug,
      nameTr: sectorGroups.nameTr,
      nameEn: sectorGroups.nameEn,
      templateId: sectorTemplates.id,
      sector: sectorTemplates.sector,
      name: sectorTemplates.name,
      trialWin: sectorTemplates.trialWin,
    })
    .from(sectorTemplates)
    .innerJoin(sectorGroups, eq(sectorGroups.id, sectorTemplates.sectorGroupId))
    .where(and(eq(sectorTemplates.engine, SELECTABLE_ENGINE), eq(sectorTemplates.isActive, true)))
    .orderBy(asc(sectorGroups.sortOrder), asc(sectorTemplates.code));

  const groups = new Map<string, SelectableSectorGroup>();
  for (const { slug, nameTr, nameEn, ...sector } of rows) {
    const group = groups.get(slug) ?? { slug, nameTr, nameEn, sectors: [] };
    group.sectors.push(sector);
    groups.set(slug, group);
  }
  return [...groups.values()];
}

/**
 * The location onboarding writes to: the oldest active one ("Ana şube" for new
 * organizations). Further locations are managed from location settings.
 */
export async function getPrimaryLocation(db: ScopedDb) {
  const rows = await db.select(locations, eq(locations.isActive, true));
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0] ?? null;
}

export async function getBusinessProfile(db: ScopedDb) {
  const [profile] = await db.select(businessProfiles);
  return profile ?? null;
}

export async function getOnboardingProgress(db: ScopedDb): Promise<OnboardingProgress> {
  const [profile, location, sources, channels, testChats] = await inOrder([
    () => getBusinessProfile(db),
    () => getPrimaryLocation(db),
    () => db.select(knowledgeSources),
    () => db.select(channelConnections),
    () => db.select(conversations, eq(conversations.isTest, true)),
  ]);
  return {
    hasSector: Boolean(profile?.sectorTemplateId),
    hasDetails: Boolean(location?.address && location.workingHours),
    knowledgeSourceCount: sources.length,
    channelCount: channels.length,
    testChatCount: testChats.length,
  };
}

export class OnboardingError extends Error {
  constructor(readonly code: "template_not_selectable" | "no_location") {
    super(code);
  }
}

/** Creates the business profile on first choice; later choices switch the template. */
export async function chooseSector(
  db: ScopedDb,
  tx: Queryable,
  input: { templateId: string; displayName: string },
): Promise<void> {
  const [template] = await tx
    .select({ id: sectorTemplates.id })
    .from(sectorTemplates)
    .where(
      and(
        eq(sectorTemplates.id, input.templateId),
        eq(sectorTemplates.engine, SELECTABLE_ENGINE),
        eq(sectorTemplates.isActive, true),
      ),
    );
  if (!template) throw new OnboardingError("template_not_selectable");

  const profile = await getBusinessProfile(db);
  if (profile) {
    await db.update(businessProfiles, { sectorTemplateId: template.id }, eq(businessProfiles.id, profile.id));
  } else {
    await db.insert(businessProfiles, { sectorTemplateId: template.id, displayName: input.displayName });
  }
}

/**
 * Saves the details step: address, phone and hours on the primary location, tone on the
 * profile, and the organization-wide catalog. The catalog is replaced as a whole because
 * this form shows and edits every organization-wide item.
 */
export async function saveBusinessDetails(db: ScopedDb, details: BusinessDetails): Promise<void> {
  const location = await getPrimaryLocation(db);
  if (!location) throw new OnboardingError("no_location");

  await db.update(
    locations,
    {
      address: details.address,
      city: details.city,
      phone: details.phone,
      workingHours: toWeeklyHours(details.workingHours),
    },
    eq(locations.id, location.id),
  );
  await db.update(businessProfiles, {
    tone: details.tone,
    phone: details.phone,
    monthlyGoal: details.monthlyGoal ?? null,
    ...(details.followUpEnabled === undefined ? {} : { followUpEnabled: details.followUpEnabled }),
    ...(details.bookingUrl === undefined ? {} : { bookingUrl: details.bookingUrl }),
  });
  await db.delete(catalogItems, isNull(catalogItems.locationId));
  // now() is fixed for the whole transaction; offset createdAt so items keep the order they were typed in
  const base = Date.now();
  const inserted = await db.insert(
    catalogItems,
    details.services.map((s, i) => ({
      name: s.name,
      priceMinor: s.priceMinor,
      priceMaxMinor: s.priceMaxMinor,
      durationMinutes: s.durationMinutes,
      createdAt: new Date(base + i),
    })),
  );
  // Add-ons are picked by name in the form; link them now that every item has an id
  const idByName = new Map(inserted.map((row) => [row.name, row.id]));
  for (const [i, service] of details.services.entries()) {
    const row = inserted[i];
    const upsellId = service.upsellWith ? idByName.get(service.upsellWith) : undefined;
    if (row && upsellId && upsellId !== row.id) {
      await db.update(catalogItems, { upsellItemId: upsellId }, eq(catalogItems.id, row.id));
    }
  }
}

/** Organization-wide catalog items, in the order they were entered. */
export async function listOrganizationCatalog(db: ScopedDb) {
  const rows = await db.select(catalogItems, isNull(catalogItems.locationId));
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}
