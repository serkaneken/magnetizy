import { describe, expect, it, vi } from "vitest";
import { PlacesError } from "../src/founder";
import {
  auditGoogleProfile,
  fetchGoogleProfile,
  googleReviewUrl,
  readGoogleProfile,
  type GoogleProfile,
} from "../src/growth";

const base: GoogleProfile = {
  placeId: "me",
  name: "Yıldız Kuaför",
  rating: 4.2,
  reviewCount: 46,
  photoCount: 3,
  hasHours: false,
  hasWebsite: false,
  hasPhone: true,
  mapsUrl: null,
  competitors: [
    { name: "A", rating: 4.8, reviewCount: 320 },
    { name: "B", rating: 4.6, reviewCount: 240 },
    { name: "C", rating: 4.7, reviewCount: 280 },
  ],
  fetchedAt: "2026-10-30T10:00:00.000Z",
};

describe("auditGoogleProfile", () => {
  it("compares the business with its nearby competitors first", () => {
    const audit = auditGoogleProfile(base);
    expect(audit.competitorAverage).toEqual({ rating: 4.7, reviewCount: 280 });
    expect(audit.ratingRank).toBe(4);
    expect(audit.totalCompared).toBe(4);
    expect(audit.findings.map((f) => f.code)).toEqual([
      "behind_competitors_rating",
      "behind_competitors_reviews",
      "no_hours",
      "few_photos",
      "no_website",
    ]);
    expect(audit.findings[0]?.params).toEqual({ rating: 4.2, average: 4.7, competitors: 3 });
  });

  it("finds nothing to fix for a strong listing", () => {
    const audit = auditGoogleProfile({
      ...base,
      rating: 4.9,
      reviewCount: 500,
      photoCount: 10,
      hasHours: true,
      hasWebsite: true,
    });
    expect(audit.findings).toEqual([]);
    expect(audit.ratingRank).toBe(1);
  });

  it("falls back to absolute thresholds without competitors", () => {
    const audit = auditGoogleProfile({ ...base, competitors: [], rating: 4.0, reviewCount: 12 });
    expect(audit.findings.map((f) => f.code)).toContain("low_rating");
    expect(audit.findings.map((f) => f.code)).toContain("few_reviews");
  });
});

describe("readGoogleProfile", () => {
  it("drops snapshots older than Google's 30-day cache limit", () => {
    expect(readGoogleProfile(base, new Date("2026-11-20T10:00:00Z"))).not.toBeNull();
    expect(readGoogleProfile(base, new Date("2026-12-05T10:00:00Z"))).toBeNull();
    expect(readGoogleProfile({ nope: true })).toBeNull();
  });
});

describe("fetchGoogleProfile", () => {
  it("needs an API key", async () => {
    await expect(
      fetchGoogleProfile({ businessName: "x", sector: "kuaför", area: "Kadıköy" }, { apiKey: "" }),
    ).rejects.toEqual(new PlacesError("not_configured"));
  });

  it("combines the listing's details with nearby competitors, excluding itself", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("searchText")) {
        const body = JSON.parse(String(init!.body)) as { textQuery: string };
        const places = body.textQuery.startsWith("Yıldız")
          ? [{ id: "me", displayName: { text: "Yıldız Kuaför" } }]
          : [
              { id: "me", displayName: { text: "Yıldız Kuaför" }, rating: 4.2, userRatingCount: 46 },
              { id: "c1", displayName: { text: "Rakip 1" }, rating: 4.8, userRatingCount: 320 },
            ];
        return new Response(JSON.stringify({ places }));
      }
      expect(String(url)).toContain("/places/me");
      return new Response(
        JSON.stringify({
          id: "me",
          displayName: { text: "Yıldız Kuaför" },
          rating: 4.2,
          userRatingCount: 46,
          photos: [{}, {}],
          googleMapsUri: "https://maps",
        }),
      );
    });
    const profile = await fetchGoogleProfile(
      { businessName: "Yıldız Kuaför", sector: "kuaför", area: "Kadıköy" },
      { apiKey: "k", fetchFn: fetchFn as typeof fetch },
      new Date("2026-10-30T10:00:00Z"),
    );
    expect(profile).toMatchObject({
      placeId: "me",
      rating: 4.2,
      reviewCount: 46,
      photoCount: 2,
      hasHours: false,
      competitors: [{ name: "Rakip 1", rating: 4.8, reviewCount: 320 }],
    });
  });
});

describe("googleReviewUrl", () => {
  it("opens the place's review form and encodes the id", () => {
    expect(googleReviewUrl("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe(
      "https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4",
    );
    expect(googleReviewUrl("a b&c")).toBe("https://search.google.com/local/writereview?placeid=a%20b%26c");
  });
});
