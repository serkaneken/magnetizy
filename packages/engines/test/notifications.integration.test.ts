import { HashingEmbeddingProvider, type ReplyModel, type ReplyOutput } from "@ai-asistan/ai";
import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import {
  businessProfiles,
  catalogItems,
  locations,
  memberships,
  pushSubscriptions,
  users,
} from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, ownerDb, resetTenants } from "@ai-asistan/db/testing";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureWebchatConnection, handleWebchatMessage } from "../src/messaging";
import {
  savePushSubscription,
  webPushNotifier,
  type Notifier,
  type OwnerNotification,
} from "../src/notifications";
import { DEFAULT_WORKING_HOURS, toWeeklyHours } from "../src/onboarding";

const embedder = new HashingEmbeddingProvider();
const config = { publicKey: "pub", privateKey: "priv", subject: "mailto:test@example.com" };
const createdUsers: string[] = [];

async function member(orgId: string, role: string, locationIds: string[] = []): Promise<string> {
  const [user] = await ownerDb
    .insert(users)
    .values({
      name: role,
      email: `push-${role}-${Date.now()}-${Math.random()}@example.com`,
      emailVerified: true,
    })
    .returning();
  createdUsers.push(user!.id);
  await ownerDb.insert(memberships).values({ organizationId: orgId, userId: user!.id, role, locationIds });
  return user!.id;
}

const device = (name: string) => ({
  endpoint: `https://push.example.com/${name}`,
  keys: { p256dh: `p256dh-key-${name}`, auth: `auth-key-${name}` },
});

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

describe("owner notifications", () => {
  let owner: TenantContext;
  let orgId: string;
  let mainLocation: string;
  let route: ChannelRoute;

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    orgId = org.id;
    mainLocation = org.mainLocationId;
    owner = { organizationId: org.id, locationScope: "all" };
    const key = await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
        const allDay = toWeeklyHours(
          Object.fromEntries(
            Object.keys(DEFAULT_WORKING_HOURS).map((d) => [
              d,
              { closed: false, open: "00:00", close: "23:59" },
            ]),
          ) as typeof DEFAULT_WORKING_HOURS,
        );
        await db.update(locations, { workingHours: allDay }, eq(locations.id, mainLocation));
        return (await ensureWebchatConnection(db, mainLocation)).externalId;
      },
      appDb,
    );
    route = (await resolveChannelRoute("webchat", key, appDb))!;
  });

  afterAll(async () => {
    if (createdUsers.length) await ownerDb.delete(users).where(inArray(users.id, createdUsers));
    await closeAll();
  });

  it("reaches owners and the location's own staff, not staff of other locations", async () => {
    const [other] = await withTenant(owner, (db) => db.insert(locations, { name: "Kadıköy" }), appDb);
    const boss = await member(orgId, "owner");
    const here = await member(orgId, "staff", [mainLocation]);
    const elsewhere = await member(orgId, "staff", [other!.id]);
    await withTenant(
      owner,
      async (db) => {
        await savePushSubscription(db, boss, device("boss"));
        await savePushSubscription(db, here, device("here"));
        await savePushSubscription(db, elsewhere, device("elsewhere"));
      },
      appDb,
    );
    const send = vi.fn(async () => ({ statusCode: 201, body: "", headers: {} }));
    await webPushNotifier(config, { db: appDb, send })(owner, {
      locationId: mainLocation,
      title: "t",
      body: "b",
      url: "/tr/appointments",
      tag: "x",
    });
    const endpoints = send.mock.calls.map((c) => (c as unknown as [{ endpoint: string }])[0].endpoint).sort();
    expect(endpoints).toEqual(["https://push.example.com/boss", "https://push.example.com/here"]);
  });

  it("sends business-wide news (no location) to owners and admins only", async () => {
    const boss = await member(orgId, "owner");
    const staff = await member(orgId, "staff", [mainLocation]);
    await withTenant(
      owner,
      async (db) => {
        await savePushSubscription(db, boss, device("boss"));
        await savePushSubscription(db, staff, device("staff"));
      },
      appDb,
    );
    const send = vi.fn(async () => ({ statusCode: 201, body: "", headers: {} }));
    await webPushNotifier(config, { db: appDb, send })(owner, {
      locationId: null,
      title: "t",
      body: "b",
      url: "/",
      tag: "x",
    });
    const endpoints = send.mock.calls.map((c) => (c as unknown as [{ endpoint: string }])[0].endpoint);
    expect(endpoints).toEqual(["https://push.example.com/boss"]);
  });

  it("forgets devices the browser dropped, and never throws", async () => {
    const boss = await member(orgId, "owner");
    await withTenant(owner, (db) => savePushSubscription(db, boss, device("old")), appDb);
    const send = vi.fn(async () => {
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    });
    const notify = webPushNotifier(config, { db: appDb, send });
    await expect(
      notify(owner, { locationId: mainLocation, title: "t", body: "b", url: "/", tag: "x" }),
    ).resolves.toBeUndefined();
    expect(await withTenant(owner, (db) => db.select(pushSubscriptions), appDb)).toHaveLength(0);
  });

  it("does nothing until push keys are configured", async () => {
    const send = vi.fn();
    await webPushNotifier(null, { db: appDb, send })(owner, {
      locationId: mainLocation,
      title: "t",
      body: "b",
      url: "/",
      tag: "x",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("tells the business about a new appointment request and a customer who needs a person", async () => {
    const [cut] = await withTenant(
      owner,
      (db) => db.insert(catalogItems, { name: "Saç kesimi", priceMinor: 35000, durationMinutes: 30 }),
      appDb,
    );
    const sent: OwnerNotification[] = [];
    const notify: Notifier = async (_ctx, n) => void sent.push(n);
    const tomorrow = new Date(Date.now() + 86_400_000);
    const local = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(tomorrow);

    await handleWebchatMessage(
      route,
      { visitorId: "visitor-push-000000001", message: "Yarın 15:00 kesim, adım Ayşe, 05321112233" },
      {
        model: model({
          reply: "Talebinizi aldım.",
          booking: {
            serviceIds: [cut!.id],
            startsAt: `${local} 15:00`,
            customerName: "Ayşe",
            phone: "05321112233",
          },
        }),
        embedder,
        db: appDb,
        notify,
      },
    );
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-push-000000002", message: "Yetkiliyle görüşmek istiyorum" },
      { model: model({ intent: "human_request", needsHuman: true }), embedder, db: appDb, notify },
    );

    expect(sent[0]).toMatchObject({ title: "📅 Yeni randevu talebi", url: "/tr/appointments" });
    expect(sent[0]?.body).toMatch(/^Ayşe · Saç kesimi · .+ 15:00$/);
    expect(sent[1]).toMatchObject({
      title: "💬 Müşteri cevabını bekliyor",
      body: "Yetkiliyle görüşmek istiyorum",
    });
    expect(sent[1]?.url).toMatch(/^\/tr\/inbox\/[0-9a-f-]{36}$/);
  });
});
