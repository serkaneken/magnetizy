import { describe, expect, it } from "vitest";
import { orgSlug } from "../src/lib/slug";
import { trialDaysLeft } from "../src/lib/trial";

describe("orgSlug", () => {
  it("transliterates Turkish characters", () => {
    expect(orgSlug("Yıldız Kuaför & Güzellik", "ab12")).toBe("yildiz-kuafor-guzellik-ab12");
    expect(orgSlug("İSTANBUL ŞUBE", "ab12")).toBe("istanbul-sube-ab12");
  });

  it("falls back when nothing usable is left", () => {
    expect(orgSlug("!!!", "ab12")).toBe("isletme-ab12");
  });

  it("adds a random suffix by default", () => {
    expect(orgSlug("Salon")).toMatch(/^salon-[a-z0-9]{1,4}$/);
  });
});

describe("trialDaysLeft", () => {
  const now = new Date("2026-10-28T12:00:00Z");

  it("rounds partial days up", () => {
    expect(trialDaysLeft(new Date("2026-11-04T12:00:00Z"), now)).toBe(7);
    expect(trialDaysLeft(new Date("2026-10-28T13:00:00Z"), now)).toBe(1);
  });

  it("never goes negative", () => {
    expect(trialDaysLeft(new Date("2026-10-20T00:00:00Z"), now)).toBe(0);
  });
});
