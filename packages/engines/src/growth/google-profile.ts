import type { ScopedDb } from "@ai-asistan/db";
import { businessProfiles } from "@ai-asistan/db/schema";
import { z } from "zod";
import { PlacesError, searchPlaces, type PlaceResult } from "../founder/places";

/**
 * "Get found" carrot: how a business looks on Google Maps next to its nearby competitors.
 * Only what the official Places API (New) returns is claimed. It does not expose owner
 * replies to reviews, so nothing here says "unanswered reviews".
 */

const DETAILS_FIELDS = [
  "id",
  "displayName",
  "rating",
  "userRatingCount",
  "photos",
  "regularOpeningHours",
  "websiteUri",
  "nationalPhoneNumber",
  "googleMapsUri",
].join(",");

const detailsResponse = z.object({
  id: z.string(),
  displayName: z.object({ text: z.string() }).optional(),
  rating: z.number().optional(),
  userRatingCount: z.number().optional(),
  photos: z.array(z.unknown()).optional(),
  regularOpeningHours: z.unknown().optional(),
  websiteUri: z.string().optional(),
  nationalPhoneNumber: z.string().optional(),
  googleMapsUri: z.string().optional(),
});

/** Google lets us cache place details for 30 days; older snapshots are refreshed or hidden. */
export const GOOGLE_CACHE_DAYS = 30;

export const googleProfileSchema = z.object({
  placeId: z.string(),
  name: z.string(),
  rating: z.number().nullable(),
  reviewCount: z.number().int().nullable(),
  /** The API returns at most 10 photos, so 10 means "10 or more". */
  photoCount: z.number().int(),
  hasHours: z.boolean(),
  hasWebsite: z.boolean(),
  hasPhone: z.boolean(),
  mapsUrl: z.string().nullable(),
  competitors: z.array(
    z.object({ name: z.string(), rating: z.number().nullable(), reviewCount: z.number().nullable() }),
  ),
  fetchedAt: z.string(),
});
export type GoogleProfile = z.infer<typeof googleProfileSchema>;

export interface PlacesDeps {
  apiKey?: string;
  fetchFn?: typeof fetch;
}

async function placeDetails(
  placeId: string,
  { apiKey = process.env.GOOGLE_MAPS_API_KEY, fetchFn = fetch }: PlacesDeps,
) {
  if (!apiKey) throw new PlacesError("not_configured");
  const res = await fetchFn(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=tr`,
    {
      headers: { "x-goog-api-key": apiKey, "x-goog-fieldmask": DETAILS_FIELDS },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!res.ok) throw new PlacesError("request_failed");
  return detailsResponse.parse(await res.json());
}

const MAX_COMPETITORS = 5;

/**
 * Fetches the business's listing and its nearest competitors in the same sector and area.
 * Without a place id, the best text match for the business name is used.
 */
export async function fetchGoogleProfile(
  input: { placeId?: string | null; businessName: string; sector: string; area: string },
  deps: PlacesDeps = {},
  now: Date = new Date(),
): Promise<GoogleProfile | null> {
  let placeId = input.placeId ?? null;
  if (!placeId) {
    const [match] = await searchPlaces({ sector: input.businessName, area: input.area }, deps);
    if (!match) return null;
    placeId = match.placeId;
  }
  const details = await placeDetails(placeId, deps);
  const nearby: PlaceResult[] = await searchPlaces({ sector: input.sector, area: input.area }, deps);
  return {
    placeId: details.id,
    name: details.displayName?.text ?? input.businessName,
    rating: details.rating ?? null,
    reviewCount: details.userRatingCount ?? null,
    photoCount: details.photos?.length ?? 0,
    hasHours: Boolean(details.regularOpeningHours),
    hasWebsite: Boolean(details.websiteUri),
    hasPhone: Boolean(details.nationalPhoneNumber),
    mapsUrl: details.googleMapsUri ?? null,
    competitors: nearby
      .filter((p) => p.placeId !== details.id && p.rating !== null)
      .slice(0, MAX_COMPETITORS)
      .map((p) => ({ name: p.name, rating: p.rating, reviewCount: p.ratingCount })),
    fetchedAt: now.toISOString(),
  };
}

/** Stored snapshot, re-validated, and dropped once older than Google's cache limit. */
export function readGoogleProfile(raw: unknown, now: Date = new Date()): GoogleProfile | null {
  const parsed = googleProfileSchema.safeParse(raw);
  if (!parsed.success) return null;
  const ageDays = (now.getTime() - new Date(parsed.data.fetchedAt).getTime()) / 86_400_000;
  return ageDays <= GOOGLE_CACHE_DAYS ? parsed.data : null;
}

// ---------- Audit ----------

export type GoogleFindingCode =
  | "behind_competitors_rating"
  | "behind_competitors_reviews"
  | "low_rating"
  | "few_reviews"
  | "few_photos"
  | "no_hours"
  | "no_website";

export interface GoogleFinding {
  code: GoogleFindingCode;
  severity: 1 | 2 | 3;
  params: Record<string, string | number>;
}

export interface GoogleAudit {
  findings: GoogleFinding[];
  competitorAverage: { rating: number; reviewCount: number } | null;
  /** 1 = best rated among the business and its competitors. */
  ratingRank: number | null;
  totalCompared: number;
}

const LOW_RATING = 4.3;
const FEW_REVIEWS = 30;
const FEW_PHOTOS = 5;

const round1 = (x: number) => Math.round(x * 10) / 10;

export function auditGoogleProfile(profile: GoogleProfile): GoogleAudit {
  const rated = profile.competitors.filter((c) => c.rating !== null);
  const competitorAverage = rated.length
    ? {
        rating: round1(rated.reduce((s, c) => s + (c.rating ?? 0), 0) / rated.length),
        reviewCount: Math.round(rated.reduce((s, c) => s + (c.reviewCount ?? 0), 0) / rated.length),
      }
    : null;
  const findings: GoogleFinding[] = [];
  const rating = profile.rating;
  const reviews = profile.reviewCount ?? 0;

  if (competitorAverage && rating !== null && rating < competitorAverage.rating - 0.1) {
    findings.push({
      code: "behind_competitors_rating",
      severity: 3,
      params: { rating, average: competitorAverage.rating, competitors: rated.length },
    });
  }
  if (competitorAverage && reviews < competitorAverage.reviewCount * 0.6) {
    findings.push({
      code: "behind_competitors_reviews",
      severity: 3,
      params: { reviews, average: competitorAverage.reviewCount, competitors: rated.length },
    });
  }
  if (
    rating !== null &&
    rating < LOW_RATING &&
    !findings.some((f) => f.code === "behind_competitors_rating")
  ) {
    findings.push({ code: "low_rating", severity: 2, params: { rating } });
  }
  if (reviews < FEW_REVIEWS && !findings.some((f) => f.code === "behind_competitors_reviews")) {
    findings.push({ code: "few_reviews", severity: 2, params: { reviews } });
  }
  if (profile.photoCount < FEW_PHOTOS)
    findings.push({ code: "few_photos", severity: 1, params: { photos: profile.photoCount } });
  if (!profile.hasHours) findings.push({ code: "no_hours", severity: 2, params: {} });
  if (!profile.hasWebsite) findings.push({ code: "no_website", severity: 1, params: {} });

  const ranking = [rating, ...rated.map((c) => c.rating)]
    .filter((r): r is number => r !== null)
    .sort((a, b) => b - a);
  return {
    findings: findings.sort((a, b) => b.severity - a.severity),
    competitorAverage,
    ratingRank: rating !== null ? ranking.indexOf(rating) + 1 : null,
    totalCompared: ranking.length,
  };
}

/** The business's own listing, for the results screen. */
export async function saveBusinessGoogleProfile(db: ScopedDb, profile: GoogleProfile): Promise<void> {
  await db.update(businessProfiles, { googlePlaceId: profile.placeId, googleProfile: profile });
}

/**
 * Google's own "write a review" link for a place: opens the review form directly, so a happy
 * customer needs one scan instead of a search. Built from the place id only.
 */
export function googleReviewUrl(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}
