import "server-only";
import { getDb, withTenant, type TenantContext } from "@ai-asistan/db";
import { conversations } from "@ai-asistan/db/schema";
import { listKnowledgeSources } from "@ai-asistan/engines/knowledge";
import {
  getWebchatConnection,
  getWhatsAppConnection,
  listChatMessages,
  type TestChatMessage,
} from "@ai-asistan/engines/messaging";
import {
  DEFAULT_WORKING_HOURS,
  fromWeeklyHours,
  getBusinessProfile,
  getPrimaryLocation,
  listOrganizationCatalog,
  listSelectableSectors,
  TONES,
  type BusinessDetailsInput,
  type SelectableSector,
  type Tone,
} from "@ai-asistan/engines/onboarding";
import { and, eq } from "drizzle-orm";
import type { SourceView } from "@/app/[locale]/(app)/onboarding/knowledge/source-list";

// Data for the setup screens. The wizard and the settings pages show the same forms,
// so they load through the same functions.

/** Minor units back to what a Turkish user would type: 125050 -> "1250,50". */
function formatMinor(minor: number | null): string {
  if (minor === null) return "";
  const whole = Math.trunc(minor / 100);
  const cents = minor % 100;
  return cents ? `${whole},${String(cents).padStart(2, "0")}` : String(whole);
}

export async function loadBusinessDetails(tenant: TenantContext): Promise<BusinessDetailsInput> {
  const { location, profile, catalog } = await withTenant(tenant, async (db) => ({
    location: await getPrimaryLocation(db),
    profile: await getBusinessProfile(db),
    catalog: await listOrganizationCatalog(db),
  }));
  return {
    address: location?.address ?? "",
    city: location?.city ?? "",
    phone: location?.phone ?? profile?.phone ?? "",
    tone: TONES.includes(profile?.tone as Tone) ? (profile?.tone as Tone) : "friendly",
    monthlyGoal: profile?.monthlyGoal ?? null,
    followUpEnabled: profile?.followUpEnabled ?? true,
    bookingUrl: profile?.bookingUrl ?? "",
    workingHours: location?.workingHours ? fromWeeklyHours(location.workingHours) : DEFAULT_WORKING_HOURS,
    services: catalog.length
      ? catalog.map((c) => ({
          name: c.name,
          price:
            c.priceMaxMinor === null
              ? formatMinor(c.priceMinor)
              : `${formatMinor(c.priceMinor)}-${formatMinor(c.priceMaxMinor)}`,
          durationMinutes: c.durationMinutes,
          upsellWith: catalog.find((other) => other.id === c.upsellItemId)?.name ?? "",
        }))
      : [{ name: "", price: "", durationMinutes: null }],
  };
}

export interface SectorChoices {
  groups: { slug: string; name: string; sectors: SelectableSector[] }[];
  selectedTemplateId: string | null;
}

export async function loadSectorChoices(tenant: TenantContext, locale: string): Promise<SectorChoices> {
  // Sector templates are a global catalog, readable without a tenant context
  const [groups, profile] = await Promise.all([
    listSelectableSectors(getDb()),
    withTenant(tenant, (db) => getBusinessProfile(db)),
  ]);
  return {
    groups: groups.map((g) => ({
      slug: g.slug,
      name: locale === "en" ? g.nameEn : g.nameTr,
      sectors: g.sectors,
    })),
    selectedTemplateId: profile?.sectorTemplateId ?? null,
  };
}

export async function loadKnowledgeSources(tenant: TenantContext): Promise<SourceView[]> {
  const rows = await withTenant(tenant, (db, tx) => listKnowledgeSources(db, tx));
  return rows.map((s) => ({
    id: s.id,
    type: s.type,
    title: s.title,
    url: s.url,
    status: s.status,
    error: s.error,
    chunkCount: s.chunkCount,
    preview: s.preview,
  }));
}

export async function loadWebchatKey(tenant: TenantContext): Promise<string | null> {
  const connection = await withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    return location ? getWebchatConnection(db, location.id) : null;
  });
  return connection?.externalId ?? null;
}

/** The connected WhatsApp number as Meta shows it; null when not connected. */
export async function loadWhatsAppNumber(tenant: TenantContext): Promise<string | null> {
  const connection = await withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    return location ? getWhatsAppConnection(db, location.id) : null;
  });
  return connection?.status === "active" ? (connection.displayName ?? connection.externalId) : null;
}

/** Read only: the test conversation is created by the first message, not by visiting the page. */
export async function loadTestChat(tenant: TenantContext): Promise<TestChatMessage[]> {
  return withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    if (!location) return [];
    const existing = await db.select(
      conversations,
      and(eq(conversations.isTest, true), eq(conversations.locationId, location.id)),
    );
    const latest = existing.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    return latest ? listChatMessages(db, latest.id) : [];
  });
}

/** Links and the embed snippet point at this deployment. */
export function appUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
