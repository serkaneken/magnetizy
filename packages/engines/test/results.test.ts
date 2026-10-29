import { describe, expect, it } from "vitest";
import {
  chainSummary,
  computeByLocation,
  computeResults,
  potentialValueMinor,
  type EventRow,
} from "../src/metrics";

const at = (iso: string) => new Date(iso);
const e = (type: string, conversationId: string, iso: string, extra: Partial<EventRow> = {}): EventRow => ({
  type,
  conversationId,
  occurredAt: at(iso),
  locationId: "loc-a",
  isAfterHours: false,
  ...extra,
});

const week = { from: at("2026-10-20T00:00:00Z"), to: at("2026-10-27T00:00:00Z") };

describe("computeResults", () => {
  const events: EventRow[] = [
    // c1: night message answered by the assistant
    e("message_received", "c1", "2026-10-21T21:40:00Z", { isAfterHours: true }),
    e("ai_replied", "c1", "2026-10-21T21:40:05Z"),
    // c2: handed over, a person answered 30 minutes later
    e("message_received", "c2", "2026-10-22T10:00:00Z"),
    e("handed_off", "c2", "2026-10-22T10:00:05Z"),
    e("staff_replied", "c2", "2026-10-22T10:30:05Z"),
    // c3: handed over at night, nobody answered yet
    e("message_received", "c3", "2026-10-23T23:00:00Z", { isAfterHours: true }),
    e("handed_off", "c3", "2026-10-23T23:00:05Z"),
    // c4: before the period, must not count
    e("message_received", "c4", "2026-10-19T12:00:00Z"),
    e("ai_replied", "c4", "2026-10-19T12:00:05Z"),
    // c4 writes again inside the period: still counted by its first message, so excluded
    e("message_received", "c4", "2026-10-22T12:00:00Z"),
  ];

  it("counts customers by their first message and only what was recorded", () => {
    expect(computeResults(events, week.from, week.to)).toEqual({
      customers: 3,
      answered: 2,
      answeredAfterHours: 1,
      answeredByAssistant: 1,
      handedOff: 2,
      waitingForBusiness: 1,
      medianStaffReplyMinutes: 30,
    });
  });

  it("is all zeros without events", () => {
    expect(computeResults([], week.from, week.to)).toMatchObject({
      customers: 0,
      answered: 0,
      medianStaffReplyMinutes: null,
    });
  });
});

describe("chain summary", () => {
  it("names the best location and the one losing customers", () => {
    const events = [
      e("message_received", "a1", "2026-10-21T10:00:00Z"),
      e("ai_replied", "a1", "2026-10-21T10:00:01Z"),
      e("message_received", "a2", "2026-10-21T11:00:00Z"),
      e("ai_replied", "a2", "2026-10-21T11:00:01Z"),
      e("message_received", "b1", "2026-10-21T10:00:00Z", { locationId: "loc-b" }),
      e("handed_off", "b1", "2026-10-21T10:00:01Z", { locationId: "loc-b" }),
    ];
    expect(chainSummary(computeByLocation(events, week.from, week.to))).toEqual({
      best: "loc-a",
      mostMissed: "loc-b",
    });
  });

  it("is not shown for a single location", () => {
    expect(
      chainSummary(
        computeByLocation([e("message_received", "a1", "2026-10-21T10:00:00Z")], week.from, week.to),
      ),
    ).toBeNull();
  });
});

describe("potentialValueMinor", () => {
  it("multiplies after-hours customers by the average listed price", () => {
    expect(potentialValueMinor(9, [35000, 20000, 50000])).toBe(9 * 35000);
    expect(potentialValueMinor(3, [])).toBeNull();
  });
});
