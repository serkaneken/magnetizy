import { describe, expect, it } from "vitest";
import { formatPrice, isOpenAt, localTime } from "../src/messaging";
import { toWeeklyHours, DEFAULT_WORKING_HOURS } from "../src/onboarding";

describe("formatPrice", () => {
  it("writes prices the way the price guardrail reads them", () => {
    expect(formatPrice(35000, "TRY")).toBe("350 TL");
    expect(formatPrice(125050, "TRY")).toBe("1.250,50 TL");
  });
});

describe("opening hours", () => {
  const hours = toWeeklyHours(DEFAULT_WORKING_HOURS);

  it("uses the location's timezone", () => {
    // 2026-10-26 07:30 UTC is Monday 10:30 in Istanbul
    expect(localTime("Europe/Istanbul", new Date("2026-10-26T07:30:00Z"))).toEqual({
      weekday: "mon",
      time: "10:30",
      date: "2026-10-26",
    });
  });

  it("knows when the business is open", () => {
    expect(isOpenAt(hours, "mon", "10:30")).toBe(true);
    expect(isOpenAt(hours, "mon", "19:00")).toBe(false);
    expect(isOpenAt(hours, "sun", "12:00")).toBe(false);
    expect(isOpenAt(null, "mon", "10:30")).toBeNull();
  });
});
