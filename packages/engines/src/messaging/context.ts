import type { Queryable, ScopedDb } from "@ai-asistan/db";
import { catalogItems, locations, sectorTemplates, type WeeklyHours } from "@ai-asistan/db/schema";
import { eq, isNull, or } from "drizzle-orm";
import { getBusinessProfile } from "../onboarding/service";
import { WEEKDAYS, type Weekday } from "../onboarding/schemas";

export interface CatalogEntry {
  id: string;
  name: string;
  description: string | null;
  priceMinor: number | null;
  priceMaxMinor: number | null;
  currency: string;
  durationMinutes: number | null;
  /** The add-on the assistant suggests once with this service */
  upsellItemId: string | null;
}

/** Everything the assistant may say about the business, read from structured data only. */
export interface ReplyContext {
  businessName: string;
  tone: string | null;
  about: string | null;
  /** "#0f9d6b" or null for the default brand color */
  brandColor: string | null;
  sector: string | null;
  /** The business's own booking page; the assistant sends customers there when set */
  bookingUrl: string | null;
  systemPrompt: string | null;
  forbiddenTopics: string[];
  complianceNotes: string | null;
  location: {
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    timezone: string;
    workingHours: WeeklyHours | null;
  };
  catalog: CatalogEntry[];
}

/** Business data for one location: organization-wide catalog items plus that location's own. */
export async function loadReplyContext(
  db: ScopedDb,
  tx: Queryable,
  locationId: string,
): Promise<ReplyContext | null> {
  const [location] = await db.select(locations, eq(locations.id, locationId));
  const profile = await getBusinessProfile(db);
  if (!location || !profile) return null;

  const [template] = profile.sectorTemplateId
    ? await tx
        .select({
          sector: sectorTemplates.sector,
          systemPrompt: sectorTemplates.systemPrompt,
          forbiddenTopics: sectorTemplates.forbiddenTopics,
          complianceNotes: sectorTemplates.complianceNotes,
        })
        .from(sectorTemplates)
        .where(eq(sectorTemplates.id, profile.sectorTemplateId))
    : [];

  const items = await db.select(
    catalogItems,
    or(isNull(catalogItems.locationId), eq(catalogItems.locationId, locationId)),
  );

  return {
    businessName: profile.displayName,
    tone: profile.tone,
    about: profile.about,
    brandColor: profile.brandColor,
    sector: template?.sector ?? null,
    bookingUrl: profile.bookingUrl,
    systemPrompt: template?.systemPrompt ?? null,
    forbiddenTopics: template?.forbiddenTopics ?? [],
    complianceNotes: template?.complianceNotes ?? null,
    location: {
      name: location.name,
      address: location.address,
      city: location.city,
      phone: location.phone,
      timezone: location.timezone,
      workingHours: location.workingHours,
    },
    catalog: items
      .filter((i) => i.isActive)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((i) => ({
        id: i.id,
        name: i.name,
        description: i.description,
        priceMinor: i.priceMinor,
        priceMaxMinor: i.priceMaxMinor,
        currency: i.currency,
        durationMinutes: i.durationMinutes,
        upsellItemId: i.upsellItemId,
      })),
  };
}

/** Catalog prices the reply may mention (range ends included). */
export function allowedPrices(context: ReplyContext): number[] {
  return context.catalog.flatMap((c) =>
    [c.priceMinor, c.priceMaxMinor].filter((p): p is number => p !== null),
  );
}

/** Weekday and HH:MM at the location, so "are you open now?" is answered from data, not guessed. */
export function localTime(timezone: string, now: Date): { weekday: Weekday; time: string; date: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const weekday = String(parts.weekday).toLowerCase().slice(0, 3) as Weekday;
  return {
    weekday: WEEKDAYS.includes(weekday) ? weekday : "mon",
    time: `${parts.hour}:${parts.minute}`,
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function isOpenAt(hours: WeeklyHours | null, weekday: Weekday, time: string): boolean | null {
  if (!hours) return null;
  return (hours[weekday] ?? []).some((slot) => slot.open <= time && time < slot.close);
}
