import { describe, expect, it } from "vitest";
import {
  analyzeWebsite,
  buildPitch,
  findGaps,
  mysteryTestSchema,
  replyMinutes,
  scanWebsite,
  sentAfterHours,
  type MysteryTest,
} from "../src/founder";
import { FetchPageError } from "../src/knowledge";

const template = {
  painPoint: "Mesajlara geç dönülüyor",
  aiAction: "7/24 randevu",
  trialWin: "İlk hafta 5 randevu",
  kpi: "Randevu sayısı",
};

const page = (body: string, url = "https://salon.example/") => ({ url, contentType: "html" as const, body });

describe("analyzeWebsite", () => {
  it("finds the channels and information a customer looks for", () => {
    const scan = analyzeWebsite(
      page(`<html><head><meta name="viewport" content="width=device-width"></head><body>
        <a href="https://wa.me/905320000000">WhatsApp</a><a href="tel:+902160000000">Ara</a>
        <a href="https://instagram.com/salon">IG</a>
        <p>Saç kesimi 350 TL</p><p>Pazartesi - Cumartesi 09:00 - 19:00</p>
        <a href="https://booksy.com/salon">Randevu al</a></body></html>`),
    );
    expect(scan.signals).toEqual({
      https: true,
      mobileFriendly: true,
      whatsapp: true,
      chatWidget: false,
      onlineBooking: true,
      prices: true,
      openingHours: true,
      phoneLink: true,
      instagram: true,
    });
  });

  it("reports an empty brochure site as missing everything", () => {
    const scan = analyzeWebsite(
      page("<html><body><h1>Hoş geldiniz</h1></body></html>", "http://salon.example/"),
    );
    expect(Object.values(scan.signals).every((v) => v === false)).toBe(true);
  });

  it("records why a site could not be scanned", async () => {
    const scan = await scanWebsite("salon.example", async () => {
      throw new FetchPageError("http_error");
    });
    expect(scan).toMatchObject({ url: "https://salon.example", ok: false, error: "http_error" });
  });
});

describe("mystery shopper test", () => {
  const test = (sentAt: string, repliedAt: string | null): MysteryTest =>
    mysteryTestSchema.parse({ channel: "whatsapp", sentAt, repliedAt });

  it("measures the reply time and notices after-hours messages", () => {
    const late = test("2026-10-27T22:40", "2026-10-28T12:10");
    expect(replyMinutes(late)).toBe(810);
    expect(sentAfterHours(late)).toBe(true);
    expect(sentAfterHours(test("2026-10-27T14:00", null))).toBe(false);
    expect(replyMinutes(test("2026-10-27T14:00", null))).toBeNull();
  });

  it("rejects a reply before the message was sent", () => {
    expect(
      mysteryTestSchema.safeParse({
        channel: "whatsapp",
        sentAt: "2026-10-27T22:40",
        repliedAt: "2026-10-27T21:00",
      }).success,
    ).toBe(false);
  });
});

describe("findGaps and buildPitch", () => {
  const bare = analyzeWebsite(page("<html><body>Hoş geldiniz</body></html>"));

  it("ranks an unanswered message above everything a website scan finds", () => {
    const mystery = mysteryTestSchema.parse({
      channel: "whatsapp",
      sentAt: "2026-10-27T22:40",
      repliedAt: null,
    });
    const gaps = findGaps({ website: "salon.example", scan: bare, mystery });
    expect(gaps[0]).toMatchObject({
      code: "mystery_no_reply",
      severity: 3,
      params: { sentAt: "22:40", afterHours: 1 },
    });
    expect(gaps.map((g) => g.code)).toContain("no_instant_channel");

    const pitch = buildPitch({ template, website: "salon.example", scan: bare, mystery });
    expect(pitch.opening.code).toBe("mystery_no_reply");
    expect(pitch.carrot).toEqual({ trialWin: "İlk hafta 5 randevu", kpi: "Randevu sayısı" });
    expect(pitch.offerHostedPage).toBe(false);
  });

  it("turns a slow reply into hours", () => {
    const mystery = mysteryTestSchema.parse({
      channel: "instagram",
      sentAt: "2026-10-27T22:40",
      repliedAt: "2026-10-28T12:40",
    });
    expect(findGaps({ website: null, scan: null, mystery })[0]).toMatchObject({
      code: "mystery_slow_reply",
      params: { value: 14, unit: "hours" },
    });
  });

  it("does not count a quick reply as a gap", () => {
    const mystery = mysteryTestSchema.parse({
      channel: "whatsapp",
      sentAt: "2026-10-27T14:00",
      repliedAt: "2026-10-27T14:05",
    });
    expect(findGaps({ website: null, scan: null, mystery }).map((g) => g.code)).toEqual(["no_website"]);
  });

  it("leads with the hosted page when there is no website", () => {
    const pitch = buildPitch({ template, website: null, scan: null, mystery: null });
    expect(pitch.opening.code).toBe("no_website");
    expect(pitch.offerHostedPage).toBe(true);
  });

  it("falls back to the sector's pain when nothing was checked yet", () => {
    const complete = analyzeWebsite(
      page(
        `<meta name="viewport"><a href="https://wa.me/90">w</a><p>350 TL</p><p>Pazartesi 09:00-19:00</p>Randevu al`,
      ),
    );
    const pitch = buildPitch({ template, website: "salon.example", scan: complete, mystery: null });
    expect(pitch.gaps).toEqual([]);
    expect(pitch.opening.code).toBe("pain");
    expect(pitch.questions).toEqual([]);
  });

  it('answers "we already have a booking system" first when their site has one', () => {
    const withBooking = analyzeWebsite(page(`<a href="https://booksy.com/tr-tr/123">Online randevu</a>`));
    expect(
      buildPitch({ template, website: "salon.example", scan: withBooking, mystery: null }).objections[0],
    ).toBe("we_have_booking");
    const without = analyzeWebsite(page(`<p>Hoş geldiniz</p>`));
    expect(
      buildPitch({ template, website: "salon.example", scan: without, mystery: null }).objections,
    ).not.toContain("we_have_booking");
  });
});

describe("Google in the talk track", () => {
  const google = {
    placeId: "me",
    name: "Salon",
    rating: 4.2,
    reviewCount: 46,
    photoCount: 10,
    hasHours: true,
    hasWebsite: true,
    hasPhone: true,
    mapsUrl: null,
    competitors: [
      { name: "A", rating: 4.8, reviewCount: 320 },
      { name: "B", rating: 4.6, reviewCount: 240 },
    ],
    fetchedAt: "2026-10-30T10:00:00.000Z",
  };

  it("opens with the competitor comparison when there is no mystery shopper result", () => {
    const pitch = buildPitch({ template, website: null, scan: null, mystery: null, google });
    expect(pitch.opening).toEqual({
      code: "google_behind",
      params: { rating: 4.2, reviews: 46, averageRating: 4.7, averageReviews: 280, competitors: 2 },
    });
    expect(pitch.gaps.map((g) => g.code)).toEqual(
      expect.arrayContaining(["google_behind_rating", "google_behind_reviews"]),
    );
  });

  it("still leads with the business's own unanswered message", () => {
    const mystery = mysteryTestSchema.parse({
      channel: "whatsapp",
      sentAt: "2026-10-27T22:40",
      repliedAt: null,
    });
    expect(buildPitch({ template, website: null, scan: null, mystery, google }).opening.code).toBe(
      "mystery_no_reply",
    );
  });
});
