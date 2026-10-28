import { z } from "zod";

/**
 * Google Places API (New) text search, for finding target businesses. Official API only:
 * scraping Google Maps breaks Google's terms. Google allows only the place id to be stored
 * indefinitely; other fields may be cached for at most 30 days.
 */

export interface PlaceResult {
  placeId: string;
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  ratingCount: number | null;
}

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.businessStatus",
].join(",");

const placesResponse = z.object({
  places: z
    .array(
      z.object({
        id: z.string(),
        displayName: z.object({ text: z.string() }).optional(),
        formattedAddress: z.string().optional(),
        nationalPhoneNumber: z.string().optional(),
        websiteUri: z.string().optional(),
        rating: z.number().optional(),
        userRatingCount: z.number().optional(),
        businessStatus: z.string().optional(),
      }),
    )
    .default([]),
});

export const placeSearchSchema = z.object({
  sector: z.string().trim().min(2).max(120),
  area: z.string().trim().min(2).max(120),
});

export class PlacesError extends Error {
  constructor(readonly code: "not_configured" | "request_failed") {
    super(code);
  }
}

export async function searchPlaces(
  input: z.output<typeof placeSearchSchema>,
  {
    apiKey = process.env.GOOGLE_MAPS_API_KEY,
    fetchFn = fetch,
  }: { apiKey?: string; fetchFn?: typeof fetch } = {},
): Promise<PlaceResult[]> {
  if (!apiKey) throw new PlacesError("not_configured");
  const res = await fetchFn("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey, "x-goog-fieldmask": FIELD_MASK },
    body: JSON.stringify({
      textQuery: `${input.sector} ${input.area}`,
      languageCode: "tr",
      regionCode: "TR",
      pageSize: 20,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new PlacesError("request_failed");
  const { places } = placesResponse.parse(await res.json());
  return places
    .filter((p) => !p.businessStatus || p.businessStatus === "OPERATIONAL")
    .map((p) => ({
      placeId: p.id,
      name: p.displayName?.text ?? "",
      address: p.formattedAddress ?? null,
      phone: p.nationalPhoneNumber ?? null,
      website: p.websiteUri ?? null,
      rating: p.rating ?? null,
      ratingCount: p.userRatingCount ?? null,
    }))
    .filter((p) => p.name);
}
