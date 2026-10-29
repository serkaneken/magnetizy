import { withTenant, type TenantContext } from "@ai-asistan/db";
import { catalogItems, metricEvents, trialReports } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants } from "@ai-asistan/db/testing";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadBusinessResults } from "../src/metrics";

const DAY = 24 * 60 * 60 * 1000;

describe("business results and trial reports", () => {
  let ctx: TenantContext;
  let locationId: string;
  const trialStartedAt = new Date("2026-10-20T09:00:00Z");

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    ctx = { organizationId: org.id, locationScope: "all" };
    locationId = org.mainLocationId;
    await withTenant(
      ctx,
      async (db) => {
        await db.insert(catalogItems, [
          { name: "Saç kesimi", priceMinor: 30000 },
          { name: "Fön", priceMinor: 20000 },
        ]);
        // Day 1, at night: answered by the assistant
        await db.insert(metricEvents, [
          {
            type: "message_received",
            locationId,
            conversationId: crypto.randomUUID(),
            occurredAt: new Date(trialStartedAt.getTime() + 0.5 * DAY),
            isAfterHours: true,
          },
        ]);
        const [first] = await db.select(metricEvents);
        await db.insert(metricEvents, {
          type: "ai_replied",
          locationId,
          conversationId: first!.conversationId,
          occurredAt: new Date(first!.occurredAt.getTime() + 5000),
        });
        // Day 5: handed over, still waiting
        const late = crypto.randomUUID();
        await db.insert(metricEvents, [
          {
            type: "message_received",
            locationId,
            conversationId: late,
            occurredAt: new Date(trialStartedAt.getTime() + 5 * DAY),
            isAfterHours: false,
          },
          {
            type: "handed_off",
            locationId,
            conversationId: late,
            occurredAt: new Date(trialStartedAt.getTime() + 5 * DAY + 5000),
          },
        ]);
      },
      appDb,
    );
  });

  afterAll(closeAll);

  const load = (now: Date) =>
    withTenant(ctx, (db) => loadBusinessResults(db, { now, trialStartedAt, freezeReports: true }), appDb);

  it("freezes each trial report at its checkpoint", async () => {
    const day4 = await load(new Date(trialStartedAt.getTime() + 4 * DAY));
    expect(day4.reports.map((r) => r.kind)).toEqual(["day3"]);
    expect(day4.reports[0]?.metrics).toMatchObject({
      customers: 1,
      answeredAfterHours: 1,
      // One after-hours customer × average listed price (250 TL)
      potentialValueMinor: 25000,
    });

    const day8 = await load(new Date(trialStartedAt.getTime() + 8 * DAY));
    expect(day8.reports.map((r) => r.kind)).toEqual(["day3", "day7"]);
    expect(day8.reports[1]?.metrics).toMatchObject({ customers: 2, handedOff: 1, waitingForBusiness: 1 });
    // Day 3 did not change when more happened later
    expect(day8.reports[0]?.metrics.customers).toBe(1);

    const stored = await withTenant(ctx, (db) => db.select(trialReports), appDb);
    expect(stored).toHaveLength(2);
  });

  it("never freezes a report from a location-limited view", async () => {
    const staff: TenantContext = { organizationId: ctx.organizationId, locationScope: [locationId] };
    const seen = await withTenant(
      staff,
      (db) =>
        loadBusinessResults(db, {
          now: new Date(trialStartedAt.getTime() + 8 * DAY),
          trialStartedAt,
          freezeReports: false,
        }),
      appDb,
    );
    expect(seen.reports).toEqual([]);
    expect(await withTenant(ctx, (db) => db.select(trialReports), appDb)).toEqual([]);
  });

  it("does not write a report before its checkpoint", async () => {
    const day2 = await load(new Date(trialStartedAt.getTime() + 2 * DAY));
    expect(day2.reports).toEqual([]);
    expect(day2.last7Days.customers).toBe(1);
  });
});
