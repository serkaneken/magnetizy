import { describe, expect, it } from "vitest";
import {
  businessDetailsSchema,
  canOpenStep,
  DEFAULT_WORKING_HOURS,
  fromWeeklyHours,
  invalidSections,
  nextOnboardingStep,
  parsePriceToMinor,
  toWeeklyHours,
  type BusinessDetailsInput,
  type OnboardingProgress,
} from "../src/onboarding";

const empty: OnboardingProgress = {
  hasSector: false,
  hasDetails: false,
  knowledgeSourceCount: 0,
  channelCount: 0,
  testChatCount: 0,
};

describe("nextOnboardingStep", () => {
  it("walks the steps in order", () => {
    expect(nextOnboardingStep(empty)).toBe("sector");
    expect(nextOnboardingStep({ ...empty, hasSector: true })).toBe("details");
    expect(nextOnboardingStep({ ...empty, hasSector: true, hasDetails: true })).toBe("knowledge");
    const withKnowledge = { ...empty, hasSector: true, hasDetails: true, knowledgeSourceCount: 2 };
    // The owner tries the assistant before it goes live on a channel
    expect(nextOnboardingStep(withKnowledge)).toBe("test");
    expect(nextOnboardingStep({ ...withKnowledge, testChatCount: 1 })).toBe("channel");
  });

  it("returns the earliest gap even if later steps are done", () => {
    expect(nextOnboardingStep({ ...empty, hasSector: true, channelCount: 1 })).toBe("details");
  });

  it("returns null when everything is done", () => {
    expect(
      nextOnboardingStep({
        hasSector: true,
        hasDetails: true,
        knowledgeSourceCount: 1,
        channelCount: 1,
        testChatCount: 1,
      }),
    ).toBeNull();
  });

  it("lets users revisit finished steps but not skip ahead", () => {
    const progress = { ...empty, hasSector: true };
    expect(canOpenStep("sector", progress)).toBe(true);
    expect(canOpenStep("details", progress)).toBe(true);
    expect(canOpenStep("knowledge", progress)).toBe(false);
  });
});

describe("parsePriceToMinor", () => {
  it.each([
    ["350", 35000],
    ["350,50", 35050],
    ["350.5", 35050],
    ["1.250", 125000],
    ["1.250,75", 125075],
    ["1250.75", 125075],
    ["₺ 400", 40000],
    ["400 TL", 40000],
    ["0", 0],
  ])("%s -> %i", (raw, minor) => {
    expect(parsePriceToMinor(raw)).toBe(minor);
  });

  it.each(["", "abc", "-5", "1,2,3", "12.345.6", "1.25.000", "99999999999"])("rejects %s", (raw) => {
    expect(parsePriceToMinor(raw)).toBeNull();
  });
});

describe("working hours", () => {
  it("round-trips through the stored weekly format", () => {
    const stored = toWeeklyHours(DEFAULT_WORKING_HOURS);
    expect(stored.mon).toEqual([{ open: "09:00", close: "19:00" }]);
    expect(stored.sun).toEqual([]);
    expect(fromWeeklyHours(stored)).toEqual(DEFAULT_WORKING_HOURS);
  });
});

describe("businessDetailsSchema", () => {
  const valid: BusinessDetailsInput = {
    address: "Bağdat Cad. No: 10, Kadıköy",
    city: "İstanbul",
    phone: "+90 532 000 00 00",
    tone: "friendly",
    workingHours: DEFAULT_WORKING_HOURS,
    services: [
      { name: "Saç kesimi", price: "350", durationMinutes: 30 },
      { name: "Boya", price: "", durationMinutes: null },
    ],
  };

  it("converts prices to minor units and keeps unpriced services", () => {
    const parsed = businessDetailsSchema.parse(valid);
    expect(parsed.services).toEqual([
      { name: "Saç kesimi", priceMinor: 35000, priceMaxMinor: null, durationMinutes: 30, upsellWith: null },
      { name: "Boya", priceMinor: null, priceMaxMinor: null, durationMinutes: null, upsellWith: null },
    ]);
  });

  it("keeps a price range as the owner wrote it", () => {
    const parsed = businessDetailsSchema.parse({
      ...valid,
      services: [{ name: "Ombre", price: "1.200-2.500", durationMinutes: 120 }],
    });
    expect(parsed.services[0]).toMatchObject({ priceMinor: 120000, priceMaxMinor: 250000 });
    expect(
      businessDetailsSchema.safeParse({
        ...valid,
        services: [{ name: "Ombre", price: "2500-1200", durationMinutes: null }],
      }).success,
    ).toBe(false);
  });

  it("accepts a public booking page and refuses anything else", () => {
    const withLink = (bookingUrl: string) => businessDetailsSchema.safeParse({ ...valid, bookingUrl });
    expect(withLink("salonum.com/randevu").data?.bookingUrl).toBe("https://salonum.com/randevu");
    expect(withLink("https://booksy.com/tr-tr/12345").data?.bookingUrl).toBe(
      "https://booksy.com/tr-tr/12345",
    );
    expect(withLink("").data?.bookingUrl).toBeNull();
    for (const bad of [
      "http://salonum.com",
      "https://localhost/x",
      "https://10.0.0.1/x",
      "https://user@salon.com",
      "randevu",
    ]) {
      expect(withLink(bad).success, bad).toBe(false);
    }
  });

  it("points at the sections that need fixing", () => {
    const result = businessDetailsSchema.safeParse({
      ...valid,
      phone: "call me",
      workingHours: { ...DEFAULT_WORKING_HOURS, tue: { closed: false, open: "18:00", close: "09:00" } },
      services: [{ name: "Saç kesimi", price: "çok", durationMinutes: 30 }],
    });
    expect(result.success).toBe(false);
    expect(invalidSections(result.error!).sort()).toEqual(["phone", "services.0", "workingHours.tue"]);
  });

  it("ignores the hours of closed days", () => {
    const result = businessDetailsSchema.safeParse({
      ...valid,
      workingHours: { ...DEFAULT_WORKING_HOURS, sun: { closed: true, open: "18:00", close: "09:00" } },
    });
    expect(result.success).toBe(true);
  });

  it("requires at least one service", () => {
    expect(businessDetailsSchema.safeParse({ ...valid, services: [] }).success).toBe(false);
  });
});
