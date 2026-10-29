"use server";

import { getDb, withTenant } from "@ai-asistan/db";
import { businessProfiles, sectorTemplates } from "@ai-asistan/db/schema";
import { PlacesError, placeSearchSchema, searchPlaces, type PlaceResult } from "@ai-asistan/engines/founder";
import { fetchGoogleProfile, saveBusinessGoogleProfile } from "@ai-asistan/engines/growth";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { LOCALES } from "@ai-asistan/shared";
import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireOrganizationManager } from "@/lib/session";

const localeSchema = z.enum(LOCALES);

export type GoogleError = "not_configured" | "request_failed" | "not_found" | "invalid";

export async function findListingAction(
  rawLocale: string,
  input: unknown,
): Promise<{ results: PlaceResult[] } | { error: GoogleError }> {
  await requireOrganizationManager(localeSchema.parse(rawLocale));
  const parsed = placeSearchSchema.safeParse(input);
  if (!parsed.success) return { error: "invalid" };
  try {
    return { results: (await searchPlaces(parsed.data)).slice(0, 5) };
  } catch (e) {
    if (e instanceof PlacesError) return { error: e.code };
    throw e;
  }
}

/** Connects (or refreshes) the business's own listing and stores a snapshot with competitors. */
export async function connectListingAction(
  rawLocale: string,
  placeId: string | null,
): Promise<{ ok: true } | { error: GoogleError }> {
  const { tenant } = await requireOrganizationManager(localeSchema.parse(rawLocale));
  const id = placeId === null ? null : z.string().min(1).max(300).parse(placeId);
  // 1. Read
  const context = await withTenant(tenant, async (db) => {
    const [profile] = await db.select(businessProfiles);
    const location = await getPrimaryLocation(db);
    return { profile, location };
  });
  if (!context.profile) return { error: "not_found" };
  const [template] = context.profile.sectorTemplateId
    ? await getDb()
        .select({ sector: sectorTemplates.sector })
        .from(sectorTemplates)
        .where(eq(sectorTemplates.id, context.profile.sectorTemplateId))
    : [];
  const placeIdToUse = id ?? context.profile.googlePlaceId;
  if (!placeIdToUse) return { error: "not_found" };

  // 2. Call Google outside any transaction
  let snapshot;
  try {
    snapshot = await fetchGoogleProfile({
      placeId: placeIdToUse,
      businessName: context.profile.displayName,
      sector: template?.sector ?? context.profile.displayName,
      area: context.location?.city || context.location?.address || "Türkiye",
    });
  } catch (e) {
    if (e instanceof PlacesError) return { error: e.code };
    throw e;
  }
  if (!snapshot) return { error: "not_found" };

  // 3. Write
  await withTenant(tenant, (db) => saveBusinessGoogleProfile(db, snapshot));
  refresh();
  return { ok: true };
}
