import {
  getDb,
  tenantForRoute,
  withTenant,
  type ChannelRoute,
  type Database,
  type ScopedDb,
} from "@ai-asistan/db";
import {
  appointments,
  businessProfiles,
  channelConnections,
  contacts,
  referrals,
} from "@ai-asistan/db/schema";
import { decrypt, lookupHash } from "@ai-asistan/shared/crypto";
import { and, eq, gte, inArray, lt, ne } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { whatsappNumber } from "../growth/sleeping";

/**
 * "Bring a friend": every confirmed customer gets a personal link. A new customer who books
 * through it is the referrer's friend; both rewards unlock once the friend actually comes,
 * which the business marks on the appointment. No contacts are collected from anyone's phone:
 * the friend enters their own number, and the invitation goes from the customer's own WhatsApp.
 */

/** Rewards per referrer in 30 days: one person cannot farm unlimited discounts. */
export const MAX_REFERRALS_PER_MONTH = 10;
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export const referralProgramSchema = z.object({
  friendReward: z.string().trim().min(2).max(120),
  referrerReward: z.string().trim().min(2).max(120),
});
export type ReferralProgram = z.infer<typeof referralProgramSchema>;

export const referralCodeSchema = z.string().regex(/^[a-z0-9]{8}$/);

export async function getReferralProgram(db: ScopedDb): Promise<ReferralProgram | null> {
  const [profile] = await db.select(businessProfiles);
  return profile?.referralFriendReward && profile.referralReferrerReward
    ? { friendReward: profile.referralFriendReward, referrerReward: profile.referralReferrerReward }
    : null;
}

/** null turns the program off; links already shared then open the page without an offer. */
export async function saveReferralProgram(db: ScopedDb, program: ReferralProgram | null): Promise<void> {
  await db.update(businessProfiles, {
    referralFriendReward: program?.friendReward ?? null,
    referralReferrerReward: program?.referrerReward ?? null,
  });
}

/** The same phone written as "0532 …", "532 …" or "+90 532 …" gives the same key. */
export function phoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return lookupHash(whatsappNumber(digits) ?? digits);
}

function newCode(): string {
  return [...randomBytes(8)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export async function ensureReferralCode(db: ScopedDb, contactId: string): Promise<string> {
  const [contact] = await db.select(contacts, eq(contacts.id, contactId));
  if (!contact) throw new Error("contact not found");
  if (contact.referralCode) return contact.referralCode;
  const code = newCode();
  await db.update(contacts, { referralCode: code }, eq(contacts.id, contactId));
  return code;
}

/** The customer's personal link to the location's page; null when the page is not open. */
export async function referralLinkFor(
  db: ScopedDb,
  input: { contactId: string; locationId: string; appUrl: string; locale: "tr" | "en" },
): Promise<string | null> {
  const [chat] = await db.select(
    channelConnections,
    and(
      eq(channelConnections.channel, "webchat"),
      eq(channelConnections.locationId, input.locationId),
      eq(channelConnections.status, "active"),
    ),
  );
  if (!chat) return null;
  const code = await ensureReferralCode(db, input.contactId);
  return `${input.appUrl.replace(/\/$/, "")}/${input.locale}/c/${chat.externalId}?ref=${code}`;
}

/** For the business page: whose link this is and what the friend gets. */
export async function loadReferrer(
  route: ChannelRoute,
  code: string,
  database: Database = getDb(),
): Promise<{ firstName: string; friendReward: string } | null> {
  if (!referralCodeSchema.safeParse(code).success) return null;
  return withTenant(
    tenantForRoute(route),
    async (db) => {
      const program = await getReferralProgram(db);
      if (!program) return null;
      const [referrer] = await db.select(contacts, eq(contacts.referralCode, code));
      if (!referrer) return null;
      // First name only: the friend knows who sent it, nobody else learns a full name
      const firstName = (referrer.displayName ?? "").trim().split(/\s+/)[0] ?? "";
      return { firstName, friendReward: program.friendReward };
    },
    database,
  );
}

/**
 * Records that a booking came through a customer's link, if it is a real new customer: not
 * the referrer themselves, not someone who booked here before (on any device), not a phone
 * already referred, and within the referrer's monthly limit. Anything else books normally,
 * just without a referral.
 */
export async function attachReferral(
  db: ScopedDb,
  input: { code: string; friendContactId: string; appointmentId: string; locationId: string; phone: string },
  now: Date = new Date(),
): Promise<boolean> {
  if (!(await getReferralProgram(db))) return false;
  const [referrer] = await db.select(contacts, eq(contacts.referralCode, input.code));
  if (!referrer || referrer.id === input.friendContactId) return false;
  const hash = phoneKey(input.phone);

  const referrerBookings = await db.select(appointments, eq(appointments.contactId, referrer.id));
  if (referrer.phoneHash === hash || referrerBookings.some((a) => a.phoneHash === hash)) return false;

  const earlier = [
    ...(await db.select(
      appointments,
      and(eq(appointments.phoneHash, hash), ne(appointments.id, input.appointmentId)),
    )),
    ...(await db.select(
      appointments,
      and(eq(appointments.contactId, input.friendContactId), ne(appointments.id, input.appointmentId)),
    )),
  ];
  if (earlier.length) return false;
  const [whatsappContact] = await db.select(contacts, eq(contacts.phoneHash, hash));
  if (
    whatsappContact &&
    (await db.select(appointments, eq(appointments.contactId, whatsappContact.id))).length
  ) {
    return false;
  }
  if ((await db.select(referrals, eq(referrals.friendPhoneHash, hash))).length) return false;

  const recent = await db.select(
    referrals,
    and(
      eq(referrals.referrerContactId, referrer.id),
      gte(referrals.createdAt, new Date(now.getTime() - 30 * 86_400_000)),
    ),
  );
  if (recent.length >= MAX_REFERRALS_PER_MONTH) return false;

  await db.insert(referrals, {
    locationId: input.locationId,
    referrerContactId: referrer.id,
    friendContactId: input.friendContactId,
    friendPhoneHash: hash,
    appointmentId: input.appointmentId,
    createdAt: now,
  });
  return true;
}

export class AttendanceError extends Error {
  constructor(readonly code: "not_found" | "already_marked" | "not_yet") {
    super(code);
  }
}

export interface EarnedReferral {
  referralId: string;
  referrerName: string;
  /** Digits, for "tell them on WhatsApp"; null when we never had their number */
  referrerPhone: string | null;
  friendName: string;
  reward: string;
}

function contactPhone(
  contact: typeof contacts.$inferSelect | undefined,
  bookings: (typeof appointments.$inferSelect)[],
) {
  const token =
    contact?.phoneEncrypted ??
    bookings.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).find((a) => a.phoneEncrypted)
      ?.phoneEncrypted ??
    null;
  return token ? decrypt(token) : null;
}

/**
 * After the appointment time: did the customer come? A friend's first visit unlocks both
 * rewards; a no-show leaves the referral waiting for the friend's next booking.
 */
export async function markAttendance(
  db: ScopedDb,
  appointmentId: string,
  attended: boolean,
  now: Date = new Date(),
): Promise<{ earned: EarnedReferral | null }> {
  const [found] = await db.select(appointments, eq(appointments.id, appointmentId));
  if (!found) throw new AttendanceError("not_found");
  if (found.startsAt.getTime() > now.getTime()) throw new AttendanceError("not_yet");
  // One statement decides: two people marking at once cannot both unlock a reward
  const [marked] = await db.update(
    appointments,
    { status: attended ? "completed" : "no_show" },
    and(eq(appointments.id, appointmentId), eq(appointments.status, "confirmed")),
  );
  if (!marked) throw new AttendanceError("already_marked");
  if (!attended) return { earned: null };

  const [referral] = await db.update(
    referrals,
    { status: "earned", earnedAt: now, appointmentId: marked.id },
    and(eq(referrals.friendContactId, marked.contactId), eq(referrals.status, "pending")),
  );
  const program = await getReferralProgram(db);
  if (!referral || !program) return { earned: null };
  const [referrer] = await db.select(contacts, eq(contacts.id, referral.referrerContactId));
  const referrerBookings = await db.select(
    appointments,
    eq(appointments.contactId, referral.referrerContactId),
  );
  return {
    earned: {
      referralId: referral.id,
      referrerName: referrer?.displayName ?? "",
      referrerPhone: contactPhone(referrer, referrerBookings),
      friendName: marked.customerName ?? "",
      reward: program.referrerReward,
    },
  };
}

/** The referrer redeemed their reward at the counter. */
export async function redeemReferralReward(
  db: ScopedDb,
  referralId: string,
  now: Date = new Date(),
): Promise<void> {
  const [used] = await db.update(
    referrals,
    { status: "used", usedAt: now },
    and(eq(referrals.id, referralId), eq(referrals.status, "earned")),
  );
  if (!used) throw new AttendanceError("already_marked");
}

/** Confirmed appointments whose time passed in the last two weeks: did they come? */
export async function listToMark(db: ScopedDb, now: Date = new Date()) {
  return (
    await db.select(
      appointments,
      and(
        eq(appointments.status, "confirmed"),
        lt(appointments.startsAt, now),
        gte(appointments.startsAt, new Date(now.getTime() - 14 * 86_400_000)),
      ),
    )
  ).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
}

export interface ReferralBadges {
  /** contactId → first name of the customer who brought them (referral still pending) */
  referredBy: Map<string, string>;
  /** contactId → rewards this customer earned and has not used yet */
  rewardsDue: Map<string, { referralId: string; friendName: string }[]>;
}

/** What the appointment list shows next to a customer: "brought by Ayşe", "has a reward". */
export async function referralBadges(db: ScopedDb, contactIds: string[]): Promise<ReferralBadges> {
  const empty: ReferralBadges = { referredBy: new Map(), rewardsDue: new Map() };
  if (!contactIds.length) return empty;
  const asFriend = await db.select(
    referrals,
    and(inArray(referrals.friendContactId, contactIds), eq(referrals.status, "pending")),
  );
  const asReferrer = await db.select(
    referrals,
    and(inArray(referrals.referrerContactId, contactIds), eq(referrals.status, "earned")),
  );
  const people = [
    ...new Set([...asFriend.map((r) => r.referrerContactId), ...asReferrer.map((r) => r.friendContactId)]),
  ];
  const names = new Map(
    (people.length ? await db.select(contacts, inArray(contacts.id, people)) : []).map((c) => [
      c.id,
      (c.displayName ?? "").trim().split(/\s+/)[0] ?? "",
    ]),
  );
  for (const r of asFriend) empty.referredBy.set(r.friendContactId, names.get(r.referrerContactId) ?? "");
  for (const r of asReferrer) {
    const list = empty.rewardsDue.get(r.referrerContactId) ?? [];
    list.push({ referralId: r.id, friendName: names.get(r.friendContactId) ?? "" });
    empty.rewardsDue.set(r.referrerContactId, list);
  }
  return empty;
}

export interface ReferralResults {
  /** New customers who came through a friend's link */
  customers: number;
  /** What their first visits were worth, from the price list */
  valueMinor: number;
  /** Booked through a link, not come yet */
  waiting: number;
  top: { name: string; count: number } | null;
}

export async function referralResults(db: ScopedDb, since: Date): Promise<ReferralResults> {
  const rows = await db.select(referrals, gte(referrals.createdAt, since));
  const earned = rows.filter((r) => r.status !== "pending");
  const visits = earned.map((r) => r.appointmentId).filter((id): id is string => id !== null);
  const values = visits.length ? await db.select(appointments, inArray(appointments.id, visits)) : [];
  const counts = new Map<string, number>();
  for (const r of earned) counts.set(r.referrerContactId, (counts.get(r.referrerContactId) ?? 0) + 1);
  const [topId, topCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const [top] = topId ? await db.select(contacts, eq(contacts.id, topId)) : [];
  return {
    customers: earned.length,
    valueMinor: values.reduce((sum, a) => sum + (a.estimatedValueMinor ?? 0), 0),
    waiting: rows.length - earned.length,
    top: top ? { name: top.displayName ?? "", count: topCount } : null,
  };
}

export interface ReferralItem {
  id: string;
  referrerName: string;
  friendName: string;
  status: "pending" | "earned" | "used";
  createdAt: Date;
}

/** The latest referrals, newest first, for the owner's list. */
export async function listReferrals(db: ScopedDb, limit = 20): Promise<ReferralItem[]> {
  const rows = (await db.select(referrals))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, limit);
  if (!rows.length) return [];
  const ids = [...new Set(rows.flatMap((r) => [r.referrerContactId, r.friendContactId]))];
  const names = new Map(
    (await db.select(contacts, inArray(contacts.id, ids))).map((c) => [c.id, c.displayName ?? ""]),
  );
  return rows.map((r) => ({
    id: r.id,
    referrerName: names.get(r.referrerContactId) ?? "",
    friendName: names.get(r.friendContactId) ?? "",
    status: r.status,
    createdAt: r.createdAt,
  }));
}
