import { describe, expect, it } from "vitest";
import {
  chainSummary,
  computeByLocation,
  computeResults,
  computeSales,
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
      sales: expect.objectContaining({ appointmentsRequested: 0 }),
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

describe("computeSales", () => {
  it("counts only what happened in the period, with real values", () => {
    const events: EventRow[] = [
      // c1: night request with an add-on, confirmed
      e("appointment_requested", "c1", "2026-10-21T21:40:00Z", {
        isAfterHours: true,
        valueMinor: 45000,
        properties: { withAddOn: true },
      }),
      e("appointment_confirmed", "c1", "2026-10-22T09:00:00Z", { valueMinor: 45000 }),
      // c2: asked a price, got a reminder, then booked
      e("follow_up_sent", "c2", "2026-10-22T12:00:00Z"),
      e("appointment_requested", "c2", "2026-10-22T12:30:00Z", { valueMinor: 35000 }),
      // c3: reminded, no booking; c4: declined
      e("follow_up_sent", "c3", "2026-10-23T12:00:00Z"),
      e("appointment_declined", "c4", "2026-10-23T13:00:00Z"),
      // Outside the period
      e("appointment_confirmed", "c5", "2026-10-28T09:00:00Z", { valueMinor: 99900 }),
    ];
    expect(computeSales(events, week.from, week.to)).toEqual({
      appointmentsRequested: 2,
      appointmentsRequestedAfterHours: 1,
      appointmentsConfirmed: 1,
      confirmedValueMinor: 45000,
      addOnsAccepted: 1,
      followUpsSent: 2,
      followUpsBooked: 1,
      bookingLinksSent: 0,
    });
  });
});
