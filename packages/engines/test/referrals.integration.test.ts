import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import {
  appointments,
  businessProfiles,
  catalogItems,
  locations,
  messages,
  referrals,
} from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants } from "@ai-asistan/db/testing";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decideAppointment,
  ensureWebchatConnection,
  listAppointments,
  loadReferrer,
  loadVisitorBooking,
  markAttendance,
  referralResults,
  saveReferralProgram,
  submitBookingForm,
  redeemReferralReward,
  type BookingForm,
} from "../src/messaging";
import { DEFAULT_WORKING_HOURS, toWeeklyHours } from "../src/onboarding";

// Tuesday 2026-11-03 10:00 in Istanbul (UTC+3)
const NOW = new Date("2026-11-03T07:00:00Z");
// Thursday 2026-11-05 17:00 in Istanbul: after both appointments below
const AFTER = new Date("2026-11-05T14:00:00Z");
const APP_URL = "https://app.example.com";
const PROGRAM = {
  friendReward: "ilk gelişinde %15 indirim",
  referrerReward: "bir sonraki işleminde 100 TL indirim",
};

describe("bring a friend", () => {
  let owner: TenantContext;
  let route: ChannelRoute;
  let haircut: string;
  const notify = vi.fn(async () => {});

  beforeAll(() => {
    process.env.ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
  });

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    owner = { organizationId: org.id, locationScope: "all" };
    const result = await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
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
        const [cut] = await db.insert(catalogItems, {
          name: "Saç kesimi",
          priceMinor: 40000,
          durationMinutes: 45,
        });
        return { key: (await ensureWebchatConnection(db, org.mainLocationId)).externalId, item: cut!.id };
      },
      appDb,
    );
    haircut = result.item;
    route = (await resolveChannelRoute("webchat", result.key, appDb))!;
  });

  afterAll(closeAll);

  const owned = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant(owner, fn, appDb);
  const book = (visitorId: string, over: Partial<BookingForm>) =>
    submitBookingForm(
      route,
      {
        visitorId,
        form: {
          serviceId: haircut,
          startsAt: "2026-11-04 14:00",
          name: "Ayşe Yılmaz",
          phone: "0532 111 22 33",
          slotId: null,
          ...over,
        },
      },
      { db: appDb, notify, now: NOW },
    );
  const confirm = async (customerName: string) => {
    const [request] = await owned((db) =>
      db.select(appointments, eq(appointments.customerName, customerName)),
    );
    return decideAppointment(
      owner,
      { appointmentId: request!.id, decision: "confirm" },
      { db: appDb, now: NOW, appUrl: APP_URL },
    );
  };
  const byName = async (customerName: string) =>
    (await owned((db) => db.select(appointments, eq(appointments.customerName, customerName))))[0]!;

  /** Ayşe books and is confirmed; returns her personal code. */
  async function ayseWithCode(): Promise<string> {
    await book("visitor-ayse-12345678", {});
    const decided = await confirm("Ayşe Yılmaz");
    return /\?ref=([a-z0-9]{8})$/.exec(decided.referralLink ?? "")![1]!;
  }

  it("without a program the confirmation carries no link and a code opens no offer", async () => {
    await book("visitor-ayse-12345678", {});
    expect((await confirm("Ayşe Yılmaz")).referralLink).toBeNull();
    const chat = await owned((db) => db.select(messages, eq(messages.role, "assistant")));
    expect(chat.some((m) => m.content.includes("Arkadaşınızı getirin"))).toBe(false);
    expect((await loadVisitorBooking(route, "visitor-ayse-12345678", "tr", NOW, appDb))?.referral).toBeNull();
  });

  it("a friend who comes through the link unlocks both rewards", async () => {
    await owned((db) => saveReferralProgram(db, PROGRAM));
    const code = await ayseWithCode();
    // The confirmation tells the customer about the program, with their own link
    const chat = await owned((db) => db.select(messages, eq(messages.role, "assistant")));
    const confirmation = chat.find((m) => m.content.startsWith("Randevunuz onaylandı"));
    expect(confirmation?.content).toContain(
      `🎁 Arkadaşınızı getirin: ona ilk gelişinde %15 indirim, size bir sonraki işleminde 100 TL indirim. Bu linki paylaşmanız yeterli: ${APP_URL}/tr/c/`,
    );
    expect(confirmation?.content).toContain(`?ref=${code}`);
    expect((await loadVisitorBooking(route, "visitor-ayse-12345678", "tr", NOW, appDb))?.referral).toEqual({
      code,
      ...PROGRAM,
    });
    // The friend sees who invited them, by first name only
    expect(await loadReferrer(route, code, appDb)).toEqual({
      firstName: "Ayşe",
      friendReward: PROGRAM.friendReward,
    });

    await book("visitor-burak-12345678", { name: "Burak Can", phone: "0533 444 55 66", refCode: code });
    const requests = await owned((db) => listAppointments(db, NOW));
    expect(requests.find((a) => a.customerName === "Burak Can")?.referredBy).toBe("Ayşe");
    await confirm("Burak Can");

    const burak = await byName("Burak Can");
    await expect(owned((db) => markAttendance(db, burak.id, true, NOW))).rejects.toMatchObject({
      code: "not_yet",
    });
    const { earned } = await owned((db) => markAttendance(db, burak.id, true, AFTER));
    expect(earned).toMatchObject({
      referrerName: "Ayşe Yılmaz",
      referrerPhone: "05321112233",
      friendName: "Burak Can",
      reward: PROGRAM.referrerReward,
    });
    await expect(owned((db) => markAttendance(db, burak.id, true, AFTER))).rejects.toMatchObject({
      code: "already_marked",
    });

    // Ayşe's next visit shows the reward she earned, until it is used
    const ayse = (await owned((db) => listAppointments(db, NOW))).find(
      (a) => a.customerName === "Ayşe Yılmaz",
    );
    expect(ayse?.rewardsDue).toEqual([{ referralId: earned!.referralId, friendName: "Burak" }]);
    await owned((db) => redeemReferralReward(db, earned!.referralId, AFTER));
    await expect(owned((db) => redeemReferralReward(db, earned!.referralId, AFTER))).rejects.toMatchObject({
      code: "already_marked",
    });
    expect(await owned((db) => referralResults(db, new Date(NOW.getTime() - 86_400_000)))).toEqual({
      customers: 1,
      valueMinor: 40000,
      waiting: 0,
      top: { name: "Ayşe Yılmaz", count: 1 },
    });
  });

  it("only real new customers count: not yourself, not a known customer, not the same phone twice", async () => {
    await owned((db) => saveReferralProgram(db, PROGRAM));
    const code = await ayseWithCode();
    // Ayşe on another phone's browser, with her own number
    await book("visitor-ayse-other-device", { name: "Ayşe Y", refCode: code, startsAt: "2026-11-06 11:00" });
    // A friend with an unknown code, and one whose phone was already referred
    await book("visitor-can-123456789", { name: "Can Ak", phone: "0535 000 11 22", refCode: "zzzzzzzz" });
    await book("visitor-deniz-12345678", { name: "Deniz Su", phone: "0536 777 88 99", refCode: code });
    await book("visitor-deniz-2-1234567", {
      name: "Deniz İki",
      phone: "+90 536 777 88 99",
      refCode: code,
      startsAt: "2026-11-06 15:00",
    });
    const rows = await owned((db) => db.select(referrals));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("pending");
    expect(rows[0]!.friendContactId).toBe((await byName("Deniz Su")).contactId);
  });

  it("a no-show keeps the referral waiting for the friend's next visit", async () => {
    await owned((db) => saveReferralProgram(db, PROGRAM));
    const code = await ayseWithCode();
    await book("visitor-deniz-12345678", { name: "Deniz Su", phone: "0536 777 88 99", refCode: code });
    await confirm("Deniz Su");
    const first = await byName("Deniz Su");
    expect((await owned((db) => markAttendance(db, first.id, false, AFTER))).earned).toBeNull();
    expect((await owned((db) => db.select(referrals)))[0]!.status).toBe("pending");
    expect((await owned((db) => referralResults(db, new Date(NOW.getTime() - 86_400_000)))).waiting).toBe(1);
  });

  it("turning the program off stops new referrals; the page shows no offer", async () => {
    await owned((db) => saveReferralProgram(db, PROGRAM));
    const code = await ayseWithCode();
    await owned((db) => saveReferralProgram(db, null));
    expect(await loadReferrer(route, code, appDb)).toBeNull();
    await book("visitor-burak-12345678", { name: "Burak Can", phone: "0533 444 55 66", refCode: code });
    expect(await owned((db) => db.select(referrals))).toHaveLength(0);
  });
});
