"use server";

import { withSystemAccess } from "@ai-asistan/db";
import {
  createProspect,
  deleteProspect,
  PlacesError,
  placeSearchSchema,
  PROSPECT_STATUSES,
  prospectInputSchema,
  searchPlaces,
  setProspectStatus,
  trackedPlaceIds,
  type PlaceResult,
} from "@ai-asistan/engines/founder";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireFounder } from "@/lib/session";

const localeSchema = z.enum(LOCALES);

// Server Actions can't read the route's locale; the client passes it in
async function founder(rawLocale: string) {
  return requireFounder(localeSchema.parse(rawLocale));
}

export type PlaceSearchResult =
  | { results: (PlaceResult & { tracked: boolean })[] }
  | { error: "invalid" | "not_configured" | "request_failed" };

export async function searchPlacesAction(rawLocale: string, input: unknown): Promise<PlaceSearchResult> {
  const session = await founder(rawLocale);
  const parsed = placeSearchSchema.safeParse(input);
  if (!parsed.success) return { error: "invalid" };
  let results: PlaceResult[];
  try {
    results = await searchPlaces(parsed.data);
  } catch (e) {
    if (e instanceof PlacesError) return { error: e.code };
    throw e;
  }
  const tracked = await withSystemAccess("founder prospects: mark tracked search results", trackedPlaceIds, {
    actorUserId: session.user.id,
  });
  return { results: results.map((r) => ({ ...r, tracked: tracked.has(r.placeId) })) };
}

const trackPlaceInput = z.object({
  sectorTemplateId: z.uuid(),
  area: z.string().trim().max(120),
  place: z.object({
    placeId: z.string().min(1).max(300),
    name: z.string().min(1).max(200),
    phone: z.string().max(40).nullable(),
    website: z.string().max(300).nullable(),
  }),
});

export async function trackPlaceAction(rawLocale: string, input: unknown): Promise<boolean> {
  const session = await founder(rawLocale);
  const { sectorTemplateId, area, place } = trackPlaceInput.parse(input);
  const prospect = prospectInputSchema.parse({
    businessName: place.name,
    sectorTemplateId,
    district: area,
    publicPhone: place.phone ?? undefined,
    website: place.website ?? undefined,
    source: "google",
    googlePlaceId: place.placeId,
  });
  await withSystemAccess("founder prospects: track Google place", (tx) => createProspect(tx, prospect), {
    actorUserId: session.user.id,
  });
  refresh();
  return true;
}

export type AddProspectState = { ok: true } | { error: "invalid" } | null;

export async function addProspectAction(
  rawLocale: string,
  _prev: AddProspectState,
  formData: FormData,
): Promise<AddProspectState> {
  const session = await founder(rawLocale);
  const parsed = prospectInputSchema.safeParse({
    businessName: formData.get("businessName"),
    sectorTemplateId: formData.get("sectorTemplateId"),
    district: formData.get("district") ?? undefined,
    city: formData.get("city") ?? undefined,
    publicPhone: formData.get("publicPhone") ?? undefined,
    website: formData.get("website") ?? undefined,
    source: "manual",
  });
  if (!parsed.success) return { error: "invalid" };
  await withSystemAccess("founder prospects: add by hand", (tx) => createProspect(tx, parsed.data), {
    actorUserId: session.user.id,
  });
  refresh();
  return { ok: true };
}

export async function setProspectStatusAction(rawLocale: string, id: string, status: string): Promise<void> {
  const session = await founder(rawLocale);
  const input = z.object({ id: z.uuid(), status: z.enum(PROSPECT_STATUSES) }).parse({ id, status });
  await withSystemAccess(
    "founder prospects: change status",
    (tx) => setProspectStatus(tx, input.id, input.status),
    { actorUserId: session.user.id, metadata: { prospectId: input.id, status: input.status } },
  );
  refresh();
}

export async function deleteProspectAction(rawLocale: string, id: string): Promise<void> {
  const session = await founder(rawLocale);
  const prospectId = z.uuid().parse(id);
  await withSystemAccess("founder prospects: delete", (tx) => deleteProspect(tx, prospectId), {
    actorUserId: session.user.id,
    metadata: { prospectId },
  });
  refresh();
}
