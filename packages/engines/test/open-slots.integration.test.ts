import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import { appointments, businessProfiles, catalogItems, locations, metricEvents } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants } from "@ai-asistan/db/testing";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeOpenSlot,
  createOpenSlot,
  decideAppointment,
  ensureWebchatConnection,
  listChatMessages,
  listOpenSlots,
  loadOpenSlot,
  loadVisitorBooking,
  openSlotResults,
  submitBookingForm,
  type BookingForm,
} from "../src/messaging";
import { DEFAULT_WORKING_HOURS, toWeeklyHours } from "../src/onboarding";

// Tuesday 2026-11-03 10:00 in Istanbul (UTC+3)
const NOW = new Date("2026-11-03T07:00:00Z");
const ALICE = "visitor-alice-1234567";
const BURAK = "visitor-burak-1234567";

describe("appointments without the assistant: the form and open slots", () => {
  let owner: TenantContext;
  let route: ChannelRoute;
  let locationId: string;
  let blowDry: string;
  const notify = vi.fn(async () => {});

  beforeAll(() => {
    process.env.ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
  });

  async function setUpBusiness(name: string) {
    const org = await createOrg(name);
    const ctx: TenantContext = { organizationId: org.id, locationScope: "all" };
    const result = await withTenant(
      ctx,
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
        const [fon] = await db.insert(catalogItems, { name: "Fön", priceMinor: 30000, durationMinutes: 30 });
        return { key: (await ensureWebchatConnection(db, org.mainLocationId)).externalId, item: fon!.id };
      },
      appDb,
    );
    return {
      ctx,
      locationId: org.mainLocationId,
      item: result.item,
      route: (await resolveChannelRoute("webchat", result.key, appDb))!,
    };
  }

  beforeEach(async () => {
    await resetTenants();
    notify.mockClear();
    const business = await setUpBusiness("salon");
    owner = business.ctx;
    route = business.route;
    locationId = business.locationId;
    blowDry = business.item;
  });

  afterAll(closeAll);

  const form = (over: Partial<BookingForm> = {}): BookingForm => ({
    serviceId: blowDry,
    startsAt: "2026-11-04 14:00",
    name: "Ayşe Yılmaz",
    phone: "0532 111 22 33",
    slotId: null,
    ...over,
  });
  const submit = (visitorId: string, f: BookingForm, now = NOW) =>
    submitBookingForm(route, { visitorId, form: f }, { db: appDb, notify, now });
  const owned = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant(owner, fn, appDb);
  const openSlot = (startsAt = "2026-11-08 11:00") =>
    owned((db) => createOpenSlot(db, { locationId, catalogItemId: blowDry, startsAt }, NOW));

  it("takes a request from the form, checks it like the assistant's and tells the owner", async () => {
    expect(await submit(ALICE, form())).toEqual({
      ok: true,
      summary: "Fön",
      when: "4 Kasım Çarşamba 14:00",
      valueMinor: 30000,
    });
    const [request] = await owned((db) => db.select(appointments));
    expect(request).toMatchObject({
      status: "pending",
      customerName: "Ayşe Yılmaz",
      estimatedValueMinor: 30000,
    });
    expect(request!.openSlotId).toBeNull();
    const [event] = await owned((db) =>
      db.select(metricEvents, eq(metricEvents.type, "appointment_requested")),
    );
    expect(event!.properties).toMatchObject({ source: "form", channel: "webchat" });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: owner.organizationId }),
      expect.objectContaining({
        title: "📅 Yeni randevu talebi",
        body: expect.stringContaining("Ayşe Yılmaz · Fön"),
      }),
    );
    // The chat shows the request and our receipt, so the conversation reads like any other
    const chat = await owned((db) => listChatMessages(db, request!.conversationId!));
    expect(chat.map((m) => m.role)).toEqual(["customer", "assistant"]);
    expect(chat[0]!.content).toContain("Randevu talebi: Fön, 4 Kasım Çarşamba 14:00");
    // The phone is kept encrypted on the request, never in the message text
    expect(chat[0]!.content).not.toContain("532");

    // A request waiting for the owner carries no "bring a friend" link yet
    expect(await loadVisitorBooking(route, ALICE, "tr", NOW, appDb)).toEqual({
      status: "pending",
      summary: "Fön",
      when: "4 Kasım Çarşamba 14:00",
      referral: null,
    });
    expect(await loadVisitorBooking(route, BURAK, "tr", NOW, appDb)).toBeNull();
  });

  it("refuses closed days, past times, unknown services and missing phone numbers", async () => {
    expect(await submit(ALICE, form({ startsAt: "2026-11-08 14:00" }))).toEqual({ problem: "closed" });
    expect(await submit(ALICE, form({ startsAt: "2026-11-02 14:00" }))).toEqual({ problem: "past" });
    expect(await submit(ALICE, form({ serviceId: crypto.randomUUID() }))).toEqual({
      problem: "unknown_service",
    });
    expect(await submit(ALICE, form({ phone: "12345678901234567" }))).toEqual({ problem: "missing_contact" });
    expect(await owned((db) => db.select(appointments))).toHaveLength(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it("a customer who sends the form again changes their request instead of adding one", async () => {
    await submit(ALICE, form());
    await submit(ALICE, form({ startsAt: "2026-11-05 16:00" }));
    const rows = await owned((db) => db.select(appointments));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.startsAt.toISOString()).toBe("2026-11-05T13:00:00.000Z");
    expect(
      await owned((db) => db.select(metricEvents, eq(metricEvents.type, "appointment_requested"))),
    ).toHaveLength(1);
  });

  it("an open slot goes to the first customer, and back to the others when it is declined", async () => {
    // Sunday is closed, but the owner chose to open this time
    const slotId = await openSlot();
    expect(await openSlot()).toBe(slotId);
    expect((await loadOpenSlot(route, slotId, NOW, appDb))?.state).toBe("open");

    // The time and service come from the slot, not from what the browser sent
    const taken = await submit(ALICE, form({ slotId, startsAt: "2026-11-20 09:00" }));
    expect(taken).toMatchObject({ ok: true, when: "8 Kasım Pazar 11:00" });
    expect(notify).toHaveBeenLastCalledWith(
      expect.objectContaining({ organizationId: owner.organizationId }),
      expect.objectContaining({ title: "🎯 Boş saatin doldu: yeni talep" }),
    );
    expect((await loadOpenSlot(route, slotId, NOW, appDb))?.state).toBe("taken");
    expect(await submit(BURAK, form({ slotId, name: "Burak" }))).toEqual({ problem: "slot_taken" });
    // The first customer may still correct their own request
    expect(await submit(ALICE, form({ slotId, name: "Ayşe Y." }))).toMatchObject({ ok: true });
    expect(await owned((db) => db.select(appointments))).toHaveLength(1);
    expect((await owned((db) => listOpenSlots(db, NOW)))[0]).toMatchObject({
      state: "requested",
      customerName: "Ayşe Y.",
    });

    const [first] = await owned((db) => db.select(appointments));
    await decideAppointment(
      owner,
      { appointmentId: first!.id, decision: "decline" },
      { db: appDb, now: NOW },
    );
    expect((await owned((db) => listOpenSlots(db, NOW)))[0]?.state).toBe("open");
    expect(await submit(BURAK, form({ slotId, name: "Burak" }))).toMatchObject({ ok: true });

    const second = (await owned((db) => db.select(appointments))).find((a) => a.status === "pending")!;
    await decideAppointment(
      owner,
      { appointmentId: second.id, decision: "confirm" },
      { db: appDb, now: NOW },
    );
    expect((await owned((db) => listOpenSlots(db, NOW)))[0]).toMatchObject({
      state: "booked",
      customerName: "Burak",
    });
    expect(await owned((db) => openSlotResults(db, new Date(NOW.getTime() - 86_400_000)))).toEqual({
      appointments: 1,
      valueMinor: 30000,
    });
    // A booked slot is not taken back from the customer here
    await expect(owned((db) => closeOpenSlot(db, slotId, NOW))).rejects.toMatchObject({ code: "taken" });
  });

  it("a slot the owner closed, or whose time passed, cannot be booked", async () => {
    const slotId = await openSlot();
    await owned((db) => closeOpenSlot(db, slotId, NOW));
    expect(await owned((db) => listOpenSlots(db, NOW))).toHaveLength(0);
    expect(await submit(ALICE, form({ slotId }))).toEqual({ problem: "slot_gone" });

    const later = await openSlot("2026-11-04 11:00");
    expect(await submit(ALICE, form({ slotId: later }), new Date("2026-11-04T09:00:00Z"))).toEqual({
      problem: "slot_gone",
    });
    await expect(openSlot("2026-11-02 11:00")).rejects.toMatchObject({ code: "past" });
    await expect(openSlot("2026-12-20 11:00")).rejects.toMatchObject({ code: "too_far" });
    await expect(
      owned((db) =>
        createOpenSlot(
          db,
          { locationId, catalogItemId: crypto.randomUUID(), startsAt: "2026-11-05 11:00" },
          NOW,
        ),
      ),
    ).rejects.toMatchObject({ code: "unknown_service" });
  });

  it("another business's slot cannot be booked through this business's page", async () => {
    const other = await setUpBusiness("other");
    const foreign = await withTenant(
      other.ctx,
      (db) =>
        createOpenSlot(
          db,
          { locationId: other.locationId, catalogItemId: other.item, startsAt: "2026-11-05 11:00" },
          NOW,
        ),
      appDb,
    );
    expect(await loadOpenSlot(route, foreign, NOW, appDb)).toBeNull();
    expect(await submit(ALICE, form({ slotId: foreign }))).toEqual({ problem: "slot_gone" });
    expect(await withTenant(other.ctx, (db) => db.select(appointments), appDb)).toHaveLength(0);
  });
});
