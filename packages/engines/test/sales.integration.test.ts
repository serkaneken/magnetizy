import {
  HashingEmbeddingProvider,
  type ReplyModel,
  type ReplyOutput,
  type ReplyPrompt,
} from "@ai-asistan/ai";
import { type sendWhatsAppText } from "@ai-asistan/channels";
import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import {
  appointments,
  businessProfiles,
  catalogItems,
  conversations,
  locations,
  messages,
  metricEvents,
} from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants, systemDb } from "@ai-asistan/db/testing";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { computeSales } from "../src/metrics";
import type { AppointmentError } from "../src/messaging";
import {
  decideAppointment,
  dismissAppointment,
  ensureWebchatConnection,
  handleWebchatMessage,
  listAppointments,
  sendDueFollowUps,
  zonedLocalToUtc,
} from "../src/messaging";
import {
  businessDetailsSchema,
  DEFAULT_WORKING_HOURS,
  listOrganizationCatalog,
  saveBusinessDetails,
  toWeeklyHours,
} from "../src/onboarding";

const embedder = new HashingEmbeddingProvider();
const VISITOR = "visitor-sales-123456";
// Tuesday 2026-11-03 10:00 in Istanbul (UTC+3)
const NOW = new Date("2026-11-03T07:00:00Z");

function model(...outputs: Partial<ReplyOutput>[]): ReplyModel & { prompts: ReplyPrompt[] } {
  const prompts: ReplyPrompt[] = [];
  let call = 0;
  return {
    model: "fake",
    prompts,
    generate: vi.fn(async (prompt: ReplyPrompt) => {
      prompts.push(prompt);
      const output = outputs[Math.min(call++, outputs.length - 1)];
      return {
        reply: "",
        intent: "other" as const,
        confidence: 0.95,
        needsHuman: false,
        handoffReason: null,
        sourceIds: [],
        missingInfo: null,
        booking: null,
        ...output,
      };
    }),
  };
}

describe("selling: bookings, add-ons and follow-ups", () => {
  let owner: TenantContext;
  let route: ChannelRoute;
  let haircut: string;
  let blowDry: string;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
  });

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    owner = { organizationId: org.id, locationScope: "all" };
    const key = await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
        // Open 09:00-19:00 every day except Sunday
        const hours = toWeeklyHours(
          Object.fromEntries(
            Object.keys(DEFAULT_WORKING_HOURS).map((d) => [
              d,
              { closed: d === "sun", open: "09:00", close: "19:00" },
            ]),
          ) as typeof DEFAULT_WORKING_HOURS,
        );
        await db.update(
          locations,
          { workingHours: hours, timezone: "Europe/Istanbul" },
          eq(locations.id, org.mainLocationId),
        );
        const [fon] = await db.insert(catalogItems, { name: "Fön", priceMinor: 10000, durationMinutes: 20 });
        const [cut] = await db.insert(catalogItems, {
          name: "Saç kesimi",
          priceMinor: 35000,
          durationMinutes: 40,
          upsellItemId: fon!.id,
        });
        haircut = cut!.id;
        blowDry = fon!.id;
        return (await ensureWebchatConnection(db, org.mainLocationId)).externalId;
      },
      appDb,
    );
    route = (await resolveChannelRoute("webchat", key, appDb))!;
  });

  afterAll(closeAll);

  const deps = (m: ReplyModel, now = NOW) => ({ model: m, embedder, db: appDb, now });
  const ask = (m: ReplyModel, message: string, now = NOW) =>
    handleWebchatMessage(route, { visitorId: VISITOR, message }, deps(m, now));
  // Message times come from the app clock; move the customer's last message to the test's clock
  const lastWroteAt = (at: Date) =>
    withTenant(owner, (db) => db.update(conversations, { lastInboundAt: at }), appDb);

  it("reads local times in the location's timezone", () => {
    expect(zonedLocalToUtc("2026-11-03 15:00", "Europe/Istanbul")?.toISOString()).toBe(
      "2026-11-03T12:00:00.000Z",
    );
    expect(zonedLocalToUtc("2026-02-30 15:00", "Europe/Istanbul")).toBeNull();
    expect(zonedLocalToUtc("yarın 3'te", "Europe/Istanbul")).toBeNull();
  });

  it("tells the model the service ids and the add-on to suggest", async () => {
    const m = model({ reply: "Saç kesimi 350 TL. Yanında fön de 100 TL." });
    await ask(m, "Saç kesimi ne kadar?");
    const system = m.prompts[0]!.system;
    expect(system).toContain(`[service ${haircut}] Saç kesimi: 350 TL, 40 min [suggest add-on: Fön]`);
    // Web chat has no phone number, so the assistant asks for one
    expect(system).toContain("customer's name and phone number");
  });

  it("turns a chat into a pending appointment with its real value", async () => {
    await ask(
      model({
        reply: "Talebinizi aldım, işletme onaylayınca size yazacağız.",
        intent: "booking",
        booking: {
          serviceIds: [haircut, blowDry],
          startsAt: "2026-11-04 15:00",
          customerName: "Ayşe",
          phone: "0532 111 22 33",
        },
      }),
      "Yarın 15:00 kesim + fön, adım Ayşe, 0532 111 22 33",
    );
    const [appointment] = await withTenant(owner, (db) => db.select(appointments), appDb);
    expect(appointment).toMatchObject({
      status: "pending",
      customerName: "Ayşe",
      serviceSummary: "Saç kesimi + Fön",
      estimatedValueMinor: 45000,
      startsAt: new Date("2026-11-04T12:00:00Z"),
      endsAt: new Date("2026-11-04T13:00:00Z"),
    });
    expect(appointment?.phoneEncrypted).not.toContain("532");

    const [item] = await withTenant(owner, (db) => listAppointments(db, NOW), appDb);
    expect(item).toMatchObject({ status: "pending", phone: "05321112233", customerName: "Ayşe" });

    const events = await withTenant(owner, (db) => db.select(metricEvents), appDb);
    const requested = events.find((e) => e.type === "appointment_requested");
    expect(requested).toMatchObject({
      valueMinor: 45000,
      properties: { channel: "webchat", withAddOn: true },
    });
  });

  it("updates the open request when the customer changes the time", async () => {
    const booking = { serviceIds: [haircut], customerName: "Ayşe", phone: "05321112233" };
    await ask(
      model({ reply: "Aldım.", booking: { ...booking, startsAt: "2026-11-04 15:00" } }),
      "Yarın 15:00",
    );
    await ask(
      model({ reply: "Güncelledim.", booking: { ...booking, startsAt: "2026-11-04 17:00" } }),
      "17 olsun",
    );
    const rows = await withTenant(owner, (db) => db.select(appointments), appDb);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.startsAt).toEqual(new Date("2026-11-04T14:00:00Z"));
  });

  it.each([
    ["a service that is not in the catalog", { serviceIds: ["made-up"], startsAt: "2026-11-04 15:00" }],
    ["a time in the past", { startsAt: "2026-11-02 15:00" }],
    ["a time when the business is closed", { startsAt: "2026-11-08 15:00" }],
    ["no phone number on web chat", { phone: null }],
  ])("hands %s to a person instead of promising it", async (_label, patch) => {
    const messagesBefore = await ask(
      model({
        reply: "Talebinizi aldım.",
        booking: {
          serviceIds: [haircut],
          startsAt: "2026-11-04 15:00",
          customerName: "Ayşe",
          phone: "05321112233",
          ...patch,
        },
      }),
      "Randevu istiyorum",
    );
    const last = messagesBefore.at(-1);
    expect(last?.decision).toMatchObject({ action: "handoff", reason: "booking_unclear" });
    expect(last?.content).not.toBe("Talebinizi aldım.");
    expect(await withTenant(owner, (db) => db.select(appointments), appDb)).toHaveLength(0);
  });

  it("confirms with one click and tells the customer in the chat", async () => {
    await ask(
      model({
        reply: "Aldım.",
        booking: {
          serviceIds: [haircut],
          startsAt: "2026-11-04 15:00",
          customerName: "Ayşe",
          phone: "05321112233",
        },
      }),
      "Yarın 15:00",
    );
    const [item] = await withTenant(owner, (db) => listAppointments(db, NOW), appDb);
    const result = await decideAppointment(
      owner,
      { appointmentId: item!.id, decision: "confirm" },
      { db: appDb, now: NOW },
    );
    // No "bring a friend" program here, so no link travels with the confirmation
    expect(result).toEqual({ notified: true, phone: "05321112233", referralLink: null });

    const chat = await withTenant(owner, (db) => db.select(messages), appDb);
    // Found by content, not position: the test's fixed clock and the real one stamp messages differently
    const confirmation = chat.find((m) => m.content.startsWith("Randevunuz onaylandı"));
    expect(confirmation?.content).toMatch(/^Randevunuz onaylandı: Saç kesimi, 4 Kasım Çarşamba 15:00/);
    await expect(
      decideAppointment(owner, { appointmentId: item!.id, decision: "decline" }, { db: appDb, now: NOW }),
    ).rejects.toMatchObject({ code: "already_decided" });

    const events = await withTenant(owner, (db) => db.select(metricEvents), appDb);
    const sales = computeSales(events, new Date(NOW.getTime() - 86_400_000), new Date(NOW.getTime() + 1000));
    expect(sales).toMatchObject({
      appointmentsRequested: 1,
      appointmentsConfirmed: 1,
      confirmedValueMinor: 35000,
    });
  });

  it("follows up once, in daytime, with a customer who asked a price and went quiet", async () => {
    const asked = new Date("2026-11-03T06:00:00Z"); // 09:00 local
    await ask(model({ reply: "Saç kesimi 350 TL.", intent: "price" }), "Kesim ne kadar?", asked);
    await lastWroteAt(asked);
    const send = vi.fn<typeof sendWhatsAppText>();
    const run = (now: Date) => sendDueFollowUps({ db: appDb, systemDb, send, now });

    expect(await run(new Date(asked.getTime() + 60 * 60 * 1000))).toBe(0); // too early
    // 21:30 local: due, but nobody gets a sales message at night
    expect(await run(new Date("2026-11-03T18:30:00Z"))).toBe(0);
    expect(await run(new Date("2026-11-03T10:00:00Z"))).toBe(1);
    expect(await run(new Date("2026-11-03T11:00:00Z"))).toBe(0); // only once

    const chat = await withTenant(owner, (db) => db.select(messages), appDb);
    expect(chat.find((m) => m.intent === "follow_up")?.content).toContain("size uygun bir gün ve saat");
    expect(send).not.toHaveBeenCalled(); // web chat: the visitor sees it when they come back
  });

  it("leaves customers alone once they booked, a person took over, or follow-ups are off", async () => {
    const asked = new Date("2026-11-03T06:00:00Z");
    await ask(model({ reply: "350 TL.", intent: "price" }), "Kesim ne kadar?", asked);
    await lastWroteAt(asked);
    const due = new Date("2026-11-03T10:00:00Z");

    await withTenant(owner, (db) => db.update(businessProfiles, { followUpEnabled: false }), appDb);
    expect(await sendDueFollowUps({ db: appDb, systemDb, now: due })).toBe(0);

    await withTenant(owner, (db) => db.update(businessProfiles, { followUpEnabled: true }), appDb);
    await withTenant(owner, (db) => db.update(conversations, { handledBy: "human" }), appDb);
    expect(await sendDueFollowUps({ db: appDb, systemDb, now: due })).toBe(0);
  });

  it("links the add-on picked by name when the price list is saved", async () => {
    const details = businessDetailsSchema.parse({
      address: "Bağdat Cad. 10",
      city: "İstanbul",
      phone: "0216 000 00 00",
      tone: "friendly",
      workingHours: DEFAULT_WORKING_HOURS,
      followUpEnabled: false,
      services: [
        { name: "Saç kesimi", price: "350", durationMinutes: 40, upsellWith: "Fön" },
        { name: "Fön", price: "100", durationMinutes: 20, upsellWith: "Fön" },
      ],
    });
    const { catalog, profile } = await withTenant(
      owner,
      async (db) => {
        await saveBusinessDetails(db, details);
        return {
          catalog: await listOrganizationCatalog(db),
          profile: (await db.select(businessProfiles))[0],
        };
      },
      appDb,
    );
    const [cut, fon] = catalog;
    expect(cut?.upsellItemId).toBe(fon?.id);
    expect(fon?.upsellItemId).toBeNull(); // never itself
    expect(profile?.followUpEnabled).toBe(false);
  });

  it("sends customers to the business's own booking page instead of collecting requests", async () => {
    await withTenant(
      owner,
      (db) => db.update(businessProfiles, { bookingUrl: "https://booksy.com/tr-tr/12345" }),
      appDb,
    );
    const m = model({
      reply: "Buradan size uygun saati seçebilirsiniz: https://booksy.com/tr-tr/12345",
      intent: "booking",
      // Even if the model tries, nothing is collected here
      booking: {
        serviceIds: [haircut],
        startsAt: "2026-11-04 15:00",
        customerName: "Ayşe",
        phone: "05321112233",
      },
    });
    await ask(m, "Yarın için randevu alabilir miyim?");
    await ask(m, "Bir de cumartesi?");

    expect(m.prompts[0]!.system).toContain(
      "takes bookings on its own booking page: https://booksy.com/tr-tr/12345",
    );
    expect(await withTenant(owner, (db) => db.select(appointments), appDb)).toHaveLength(0);
    const events = await withTenant(owner, (db) => db.select(metricEvents), appDb);
    const sales = computeSales(events, new Date(0), new Date(Date.now() + 60_000));
    // Counted once per customer, however many times the link was sent
    expect(sales).toMatchObject({ bookingLinksSent: 1, appointmentsRequested: 0 });
  });

  async function requestTomorrowAt15() {
    await ask(
      model({
        reply: "Aldım.",
        booking: {
          serviceIds: [haircut],
          startsAt: "2026-11-04 15:00",
          customerName: "Ayşe",
          phone: "05321112233",
        },
      }),
      "Yarın 15:00",
    );
    const [item] = await withTenant(owner, (db) => listAppointments(db, NOW), appDb);
    return item!;
  }

  it("tells the customer once when two people confirm at the same moment", async () => {
    const item = await requestTomorrowAt15();
    const decide = () =>
      decideAppointment(owner, { appointmentId: item.id, decision: "confirm" }, { db: appDb, now: NOW });
    const results = await Promise.allSettled([decide(), decide()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "already_decided" } satisfies Partial<AppointmentError>);

    const chat = await withTenant(owner, (db) => db.select(messages), appDb);
    expect(chat.filter((m) => m.content.startsWith("Randevunuz onaylandı"))).toHaveLength(1);
    const events = await withTenant(owner, (db) => db.select(metricEvents), appDb);
    expect(events.filter((e) => e.type === "appointment_confirmed")).toHaveLength(1);
  });

  it("keeps a request nobody answered in time, flagged, and removes it without messaging", async () => {
    const item = await requestTomorrowAt15();
    const dayAfter = new Date("2026-11-05T09:00:00Z");
    const [late] = await withTenant(owner, (db) => listAppointments(db, dayAfter), appDb);
    expect(late).toMatchObject({ id: item.id, status: "pending", expired: true, phone: "05321112233" });

    // Confirming or declining a passed time makes no sense
    await expect(
      decideAppointment(owner, { appointmentId: item.id, decision: "confirm" }, { db: appDb, now: dayAfter }),
    ).rejects.toMatchObject({ code: "past" });

    const before = (await withTenant(owner, (db) => db.select(messages), appDb)).length;
    await withTenant(owner, (db) => dismissAppointment(db, item.id), appDb);
    expect(await withTenant(owner, (db) => listAppointments(db, dayAfter), appDb)).toHaveLength(0);
    expect(await withTenant(owner, (db) => db.select(messages), appDb)).toHaveLength(before);
  });

  it("reminds with the booking link when the business has its own booking page", async () => {
    await withTenant(
      owner,
      (db) => db.update(businessProfiles, { bookingUrl: "https://booksy.com/tr-tr/12345" }),
      appDb,
    );
    const asked = new Date("2026-11-03T06:00:00Z");
    await ask(model({ reply: "Saç kesimi 350 TL.", intent: "price" }), "Kesim ne kadar?", asked);
    await lastWroteAt(asked);
    expect(await sendDueFollowUps({ db: appDb, systemDb, now: new Date("2026-11-03T10:00:00Z") })).toBe(1);
    const chat = await withTenant(owner, (db) => db.select(messages), appDb);
    expect(chat.find((m) => m.intent === "follow_up")?.content).toContain("https://booksy.com/tr-tr/12345");
  });

  it("treats a new time from a customer with a confirmed appointment as a reschedule", async () => {
    const first = await requestTomorrowAt15();
    await decideAppointment(owner, { appointmentId: first.id, decision: "confirm" }, { db: appDb, now: NOW });
    await ask(
      model({
        reply: "Aldım.",
        booking: {
          serviceIds: [haircut],
          startsAt: "2026-11-05 11:00",
          customerName: "Ayşe",
          phone: "05321112233",
        },
      }),
      "Perşembe 11:00 olabilir mi?",
    );
    const items = await withTenant(owner, (db) => listAppointments(db, NOW), appDb);
    const request = items.find((i) => i.status === "pending");
    expect(request?.replaces).toEqual(new Date("2026-11-04T12:00:00Z"));

    await decideAppointment(
      owner,
      { appointmentId: request!.id, decision: "confirm" },
      { db: appDb, now: NOW },
    );
    const after = await withTenant(owner, (db) => listAppointments(db, NOW), appDb);
    // One appointment for the customer: the new time
    expect(after.map((a) => [a.status, a.startsAt.toISOString()])).toEqual([
      ["confirmed", "2026-11-05T08:00:00.000Z"],
    ]);
  });
});
