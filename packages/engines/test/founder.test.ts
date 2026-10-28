import { describe, expect, it, vi } from "vitest";
import {
  attackScore,
  dataScore,
  MIN_TRIALS_FOR_DATA,
  PlacesError,
  priorScore,
  searchPlaces,
  type GroupMetrics,
} from "../src/founder";

const noData: GroupMetrics = {
  trials: 0,
  paid: 0,
  medianHoursToFirstWin: null,
  grossMargin: null,
  refunded: 0,
  churned30d: 0,
};

describe("priorScore", () => {
  it("prefers easy, well-paying ideas", () => {
    const easyExpensive = priorScore([{ difficulty: 1, priceTier: "high" }])!;
    const hardCheap = priorScore([{ difficulty: 5, priceTier: "low" }])!;
    expect(easyExpensive).toBe(1);
    expect(hardCheap).toBeCloseTo(0.08);
  });

  it("takes the group's best idea and is null without ideas", () => {
    expect(
      priorScore([
        { difficulty: 4, priceTier: "low" },
        { difficulty: 2, priceTier: "medium" },
      ]),
    ).toBeCloseTo(0.56);
    expect(priorScore([])).toBeNull();
  });
});

describe("dataScore", () => {
  it("is null until there are enough trials", () => {
    expect(dataScore({ ...noData, trials: MIN_TRIALS_FOR_DATA - 1, paid: 4 })).toBeNull();
  });

  it("weights only the components that are known", () => {
    // Only conversion is known: the score is the conversion rate itself
    expect(dataScore({ ...noData, trials: 10, paid: 0 })).toBe(0);
    expect(dataScore({ ...noData, trials: 10, paid: 4, medianHoursToFirstWin: null })).toBeCloseTo(
      (0.4 * 0.4 + 0.2 * 1) / 0.6,
    );
  });

  it("rewards a fast first win and penalizes refunds", () => {
    const base = { ...noData, trials: 10, paid: 5, grossMargin: 0.8 };
    const fast = dataScore({ ...base, medianHoursToFirstWin: 6 })!;
    const slow = dataScore({ ...base, medianHoursToFirstWin: 70 })!;
    expect(fast).toBeGreaterThan(slow);
    expect(dataScore({ ...base, refunded: 3 })!).toBeLessThan(dataScore(base)!);
  });
});

describe("attackScore", () => {
  it("falls back to the spreadsheet prior and says so", () => {
    expect(attackScore(noData, [{ difficulty: 1, priceTier: "high" }])).toEqual({ score: 1, isPrior: true });
  });

  it("uses real data once there is enough", () => {
    const result = attackScore({ ...noData, trials: 10, paid: 2 }, [{ difficulty: 1, priceTier: "high" }]);
    // 20% conversion and no churn among the 2 paying customers
    expect(result.isPrior).toBe(false);
    expect(result.score).toBeCloseTo((0.4 * 0.2 + 0.2 * 1) / 0.6);
  });
});

describe("searchPlaces", () => {
  it("needs an API key", async () => {
    await expect(searchPlaces({ sector: "kuaför", area: "Kadıköy" }, { apiKey: "" })).rejects.toEqual(
      new PlacesError("not_configured"),
    );
  });

  it("maps operating businesses and drops closed ones", async () => {
    const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(JSON.parse(String(init!.body))).toMatchObject({ textQuery: "kuaför Kadıköy", regionCode: "TR" });
      expect((init!.headers as Record<string, string>)["x-goog-api-key"]).toBe("key");
      return new Response(
        JSON.stringify({
          places: [
            {
              id: "p1",
              displayName: { text: "Yıldız Kuaför" },
              formattedAddress: "Kadıköy/İstanbul",
              nationalPhoneNumber: "0216 000 00 00",
              rating: 4.6,
              userRatingCount: 120,
              businessStatus: "OPERATIONAL",
            },
            { id: "p2", displayName: { text: "Kapanmış Salon" }, businessStatus: "CLOSED_PERMANENTLY" },
          ],
        }),
      );
    });
    const results = await searchPlaces(
      { sector: "kuaför", area: "Kadıköy" },
      { apiKey: "key", fetchFn: fetchFn as typeof fetch },
    );
    expect(results).toEqual([
      {
        placeId: "p1",
        name: "Yıldız Kuaför",
        address: "Kadıköy/İstanbul",
        phone: "0216 000 00 00",
        website: null,
        rating: 4.6,
        ratingCount: 120,
      },
    ]);
  });

  it("reports a failed request", async () => {
    const fetchFn = vi.fn(async () => new Response("denied", { status: 403 }));
    await expect(
      searchPlaces(
        { sector: "kuaför", area: "Kadıköy" },
        { apiKey: "key", fetchFn: fetchFn as typeof fetch },
      ),
    ).rejects.toEqual(new PlacesError("request_failed"));
  });
});
