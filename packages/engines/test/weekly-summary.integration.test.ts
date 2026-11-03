import { HashingEmbeddingProvider, type ReplyModel, type ReplyOutput } from "@ai-asistan/ai";
import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import { businessProfiles, catalogItems, metricEvents, weeklySummaries } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants, systemDb } from "@ai-asistan/db/testing";
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureWebchatConnection, handleWebchatMessage } from "../src/messaging";
import {
  buildWeeklySummary,
  loadWeeklySummary,
  sendDueWeeklySummaries,
  summaryNotification,
  weekBounds,
  type WeeklySummary,
} from "../src/metrics";
import type { Notifier, OwnerNotification } from "../src/notifications";

const embedder = new HashingEmbeddingProvider();

function model(output: Partial<ReplyOutput>): ReplyModel {
  return {
    model: "fake",
    generate: vi.fn(async () => ({
      reply: "",
      intent: "other" as const,
      confidence: 0.95,
      needsHuman: false,
      handoffReason: null,
      sourceIds: [],
      missingInfo: null,
      booking: null,
      ...output,
    })),
  };
}

describe("weekBounds", () => {
  it("finds Monday 00:00 in the business's own timezone", () => {
    // Wednesday 4 November 2026, noon in Istanbul (UTC+3)
    const { lastWeekStart, thisWeekStart } = weekBounds(new Date("2026-11-04T09:00:00Z"), "Europe/Istanbul");
    expect(thisWeekStart.toISOString()).toBe("2026-11-01T21:00:00.000Z");
    expect(lastWeekStart.toISOString()).toBe("2026-10-25T21:00:00.000Z");
    // Monday just after midnight is already the new week
    expect(weekBounds(new Date("2026-11-01T21:30:00Z"), "Europe/Istanbul").thisWeekStart.toISOString()).toBe(
      "2026-11-01T21:00:00.000Z",
    );
    expect(weekBounds(new Date("2026-11-04T09:00:00Z"), "America/New_York").thisWeekStart.toISOString()).toBe(
      "2026-11-02T05:00:00.000Z",
    );
  });
});

describe("weekly summary", () => {
  let owner: TenantContext;
  let route: ChannelRoute;
  let locationId: string;

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    owner = { organizationId: org.id, locationScope: "all" };
    locationId = org.mainLocationId;
    const key = await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
        // The price the assistant quotes must be on the list, or the reply is held back
        await db.insert(catalogItems, { name: "Saç kesimi", priceMinor: 35000 });
        return (await ensureWebchatConnection(db, org.mainLocationId)).externalId;
      },
      appDb,
    );
    route = (await resolveChannelRoute("webchat", key, appDb))!;
  });

  afterAll(closeAll);

  async function event(type: string, at: Date, extra: Partial<typeof metricEvents.$inferInsert> = {}) {
    await withTenant(
      owner,
      (db) =>
        db.insert(metricEvents, { type, locationId, occurredAt: at, conversationId: randomUUID(), ...extra }),
      appDb,
    );
  }

  it("sums up the week from recorded events and picks one thing to do", async () => {
    const now = new Date();
    const from = new Date(now.getTime() - 7 * 86_400_000);
    const day = (n: number) => new Date(from.getTime() + n * 86_400_000);
    const night = randomUUID();
    await event("message_received", day(1), { conversationId: night, isAfterHours: true });
    await event("ai_replied", day(1), { conversationId: night });
    await event("appointment_requested", day(2), { valueMinor: 45000 });
    await event("appointment_confirmed", day(2), { valueMinor: 45000 });
    // The week before, for the trend
    await event("message_received", new Date(from.getTime() - 86_400_000));
    // Asked a price and went quiet
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-weekly-000000001", message: "Kesim ne kadar?" },
      { model: model({ reply: "Saç kesimi 350 TL.", intent: "price" }), embedder, db: appDb },
    );

    const summary = await withTenant(
      owner,
      (db) => buildWeeklySummary(db, { from, to: new Date(now.getTime() + 60_000), now }),
      appDb,
    );
    expect(summary).toMatchObject({
      customers: 2,
      answered: 2,
      answeredAfterHours: 1,
      appointmentsRequested: 1,
      appointmentsConfirmed: 1,
      confirmedValueMinor: 45000,
      quiet: 1,
      previousCustomers: 1,
      action: { code: "quiet", count: 1 },
    });
    expect(summaryNotification(summary)).toEqual({
      title: "📊 Geçen haftan",
      body: "mesai dışında 1 müşteri yakaladım · 1 randevu talebi · onaylanan 450 TL. Bu haftanın tek işi: fiyat sorup susan 1 kişiye yaz.",
    });
  });

  it("tells a quiet business to share its page", () => {
    const empty: WeeklySummary = {
      customers: 0,
      answered: 0,
      answeredAfterHours: 0,
      appointmentsRequested: 0,
      appointmentsConfirmed: 0,
      confirmedValueMinor: 0,
      bookingLinksSent: 0,
      followUpsBooked: 0,
      quiet: 0,
      previousCustomers: 0,
      topGap: null,
      action: { code: "share_page", count: 0 },
    };
    expect(summaryNotification(empty).body).toBe(
      "Geçen hafta kimse yazmadı. Bu haftanın tek işi: sayfanı Instagram'da ve Google'da paylaş.",
    );
  });

  it("sends once, on Monday from 09:00 in the business's timezone, to owners and admins", async () => {
    const sent: OwnerNotification[] = [];
    const notify: Notifier = async (_ctx, n) => void sent.push(n);
    const run = (iso: string) => sendDueWeeklySummaries({ now: new Date(iso), db: appDb, systemDb, notify });

    // 4 January 2027 is a Monday; Istanbul is UTC+3
    await event("message_received", new Date("2026-12-30T10:00:00Z"));
    expect(await run("2027-01-03T09:00:00Z")).toBe(0); // Sunday
    expect(await run("2027-01-04T05:59:00Z")).toBe(0); // Monday 08:59
    expect(await run("2027-01-04T06:30:00Z")).toBe(1); // Monday 09:30
    expect(await run("2027-01-04T07:30:00Z")).toBe(0); // already sent this week

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ locationId: null, url: "/tr/summary", title: "📊 Geçen haftan" });
    const [stored] = await withTenant(owner, (db) => db.select(weeklySummaries), appDb);
    expect(stored?.weekStart.toISOString()).toBe("2026-12-27T21:00:00.000Z");
    expect(stored?.summary).toMatchObject({ customers: 1 });

    // The page shows the frozen week
    const loaded = await withTenant(owner, (db) => loadWeeklySummary(db), appDb);
    expect(loaded).toMatchObject({ frozen: true, summary: { customers: 1 } });
  });
});
