import { sendWhatsAppText } from "@ai-asistan/channels";
import { getDb, withTenant, type Database, type ScopedDb, type TenantContext } from "@ai-asistan/db";
import { appointments, contacts, conversations, locations, messages } from "@ai-asistan/db/schema";
import { decrypt } from "@ai-asistan/shared/crypto";
import { and, eq, gte, inArray, ne } from "drizzle-orm";
import { recordEvent } from "../metrics/events";
import { getReferralProgram, referralBadges, referralLinkFor } from "./referrals";
import {
  assertWindowOpen,
  DeliveryError,
  markFailed,
  markSent,
  whatsappTarget,
  type WhatsAppTarget,
} from "./delivery";

/**
 * Appointment requests the assistant collected, as the business works them: one click to
 * confirm or decline, and the customer hears back on the channel they wrote from.
 */

export interface AppointmentItem {
  id: string;
  status: "pending" | "confirmed";
  customerName: string;
  /** Digits, so the owner can call; from the request (web chat) or the WhatsApp contact. */
  phone: string | null;
  serviceSummary: string;
  startsAt: Date;
  timezone: string;
  locationName: string;
  valueMinor: number | null;
  channel: string | null;
  conversationId: string | null;
  isAfterHours: boolean;
  /** A request whose time passed before anyone answered it: call the customer, then remove it. */
  expired: boolean;
  /** For a request: the same customer's confirmed appointment it would replace (a reschedule). */
  replaces: Date | null;
  /** A new customer a friend brought: give them the friend reward on this visit */
  referredBy: string | null;
  /** Friends this customer brought who came: rewards to give them */
  rewardsDue: { referralId: string; friendName: string }[];
}

export class AppointmentError extends Error {
  constructor(readonly code: "not_found" | "already_decided" | "past") {
    super(code);
  }
}

const UPCOMING_DAYS = 14;

/** Requests waiting for the business first (soonest first), then confirmed appointments coming up. */
export async function listAppointments(db: ScopedDb, now: Date = new Date()): Promise<AppointmentItem[]> {
  // Pending requests stay until someone answers them, even once their time has passed: a request
  // nobody saw must not disappear silently. Confirmed ones show for the coming two weeks.
  const rows = await db.select(appointments, inArray(appointments.status, ["pending", "confirmed"]));
  const horizon = now.getTime() + UPCOMING_DAYS * 86_400_000;
  const visible = rows.filter(
    (a) =>
      a.status === "pending" || (a.startsAt.getTime() >= now.getTime() && a.startsAt.getTime() <= horizon),
  );
  if (!visible.length) return [];

  const people = await db.select(
    contacts,
    inArray(contacts.id, [...new Set(visible.map((a) => a.contactId))]),
  );
  const places = await db.select(
    locations,
    inArray(locations.id, [...new Set(visible.map((a) => a.locationId))]),
  );
  const contactById = new Map(people.map((c) => [c.id, c]));
  const locationById = new Map(places.map((l) => [l.id, l]));
  const badges = await referralBadges(db, [...new Set(visible.map((a) => a.contactId))]);

  return visible
    .map((a) => {
      const contact = contactById.get(a.contactId);
      const location = locationById.get(a.locationId);
      const phoneToken = a.phoneEncrypted ?? contact?.phoneEncrypted ?? null;
      return {
        id: a.id,
        status: a.status as "pending" | "confirmed",
        customerName: a.customerName ?? contact?.displayName ?? "",
        phone: phoneToken ? decrypt(phoneToken) : null,
        serviceSummary: a.serviceSummary ?? "",
        startsAt: a.startsAt,
        timezone: location?.timezone ?? "Europe/Istanbul",
        locationName: location?.name ?? "",
        valueMinor: a.estimatedValueMinor,
        channel: a.sourceChannel,
        conversationId: a.conversationId,
        isAfterHours: a.isAfterHours,
        expired: a.status === "pending" && a.startsAt.getTime() < now.getTime(),
        replaces:
          a.status === "pending" && a.conversationId
            ? (rows.find(
                (other) =>
                  other.status === "confirmed" &&
                  other.conversationId === a.conversationId &&
                  other.startsAt.getTime() >= now.getTime(),
              )?.startsAt ?? null)
            : null,
        referredBy: badges.referredBy.get(a.contactId) ?? null,
        rewardsDue: badges.rewardsDue.get(a.contactId) ?? [],
      };
    })
    .sort((a, b) =>
      a.status === b.status ? a.startsAt.getTime() - b.startsAt.getTime() : a.status === "pending" ? -1 : 1,
    );
}

/** Removes a request whose time passed unanswered; the customer gets no message (call them). */
export async function dismissAppointment(db: ScopedDb, appointmentId: string): Promise<void> {
  const [dismissed] = await db.update(
    appointments,
    { status: "cancelled" },
    and(eq(appointments.id, appointmentId), eq(appointments.status, "pending")),
  );
  if (!dismissed) throw new AppointmentError("already_decided");
}

export async function countPendingAppointments(db: ScopedDb): Promise<number> {
  return (await db.select(appointments, eq(appointments.status, "pending"))).length;
}

/** "3 Kasım Salı 15:00" in the location's own timezone. */
export function formatAppointmentTime(at: Date, timezone: string, locale: "tr" | "en"): string {
  return new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", {
    timeZone: timezone,
    day: "numeric",
    month: "long",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

const CUSTOMER_TEXT = {
  confirm: {
    tr: (summary: string, when: string) => `Randevunuz onaylandı: ${summary}, ${when}. Görüşmek üzere!`,
    en: (summary: string, when: string) =>
      `Your appointment is confirmed: ${summary}, ${when}. See you then!`,
  },
  decline: {
    tr: (_summary: string, when: string) =>
      `Maalesef ${when} için yerimiz dolu. Size uygun başka bir gün ve saat yazarsanız hemen bakalım.`,
    en: (_summary: string, when: string) =>
      `Sorry, ${when} is already taken. Send us another day and time that suits you and we'll check right away.`,
  },
} as const;

export interface DecisionResult {
  /** False when the customer could not be told (WhatsApp's 24 hours passed, or sending failed): call them. */
  notified: boolean;
  phone: string | null;
  /** The customer's "bring a friend" link, sent with the confirmation while the program runs */
  referralLink: string | null;
}

const REFERRAL_TEXT = {
  tr: (friend: string, you: string, link: string) =>
    `🎁 Arkadaşınızı getirin: ona ${friend}, size ${you}. Bu linki paylaşmanız yeterli: ${link}`,
  en: (friend: string, you: string, link: string) =>
    `🎁 Bring a friend: they get ${friend}, you get ${you}. Just share this link: ${link}`,
} as const;

/**
 * Confirms or declines a request and tells the customer. After a decline the assistant keeps
 * answering, so the customer's next suggestion becomes a new request.
 */
export async function decideAppointment(
  ctx: TenantContext,
  input: { appointmentId: string; decision: "confirm" | "decline"; locale?: "tr" | "en" },
  deps: {
    db?: Database;
    send?: typeof sendWhatsAppText;
    now?: Date;
    /** Where customer links point; without it no "bring a friend" link is sent */
    appUrl?: string;
  } = {},
): Promise<DecisionResult> {
  const database = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const locale = input.locale ?? "tr";

  // 1. Decide and store the customer's message; WhatsApp delivery happens after the commit
  const prepared = await withTenant(
    ctx,
    async (db) => {
      const [found] = await db.select(appointments, eq(appointments.id, input.appointmentId));
      if (!found) throw new AppointmentError("not_found");
      // Confirming or "that time is taken" makes no sense once the time has passed
      if (found.status === "pending" && found.startsAt.getTime() < now.getTime()) {
        throw new AppointmentError("past");
      }
      const confirmed = input.decision === "confirm";
      // Decide in one statement: two people clicking at once cannot both tell the customer
      const [appointment] = await db.update(
        appointments,
        { status: confirmed ? "confirmed" : "cancelled" },
        and(eq(appointments.id, found.id), eq(appointments.status, "pending")),
      );
      if (!appointment) throw new AppointmentError("already_decided");
      // A confirmed new time replaces the customer's earlier appointment in this conversation
      if (confirmed && appointment.conversationId) {
        await db.update(
          appointments,
          { status: "cancelled" },
          and(
            eq(appointments.conversationId, appointment.conversationId),
            eq(appointments.status, "confirmed"),
            ne(appointments.id, appointment.id),
            gte(appointments.startsAt, now),
          ),
        );
      }
      const [location] = await db.select(locations, eq(locations.id, appointment.locationId));
      await recordEvent(
        db,
        {
          type: confirmed ? "appointment_confirmed" : "appointment_declined",
          locationId: appointment.locationId,
          conversationId: appointment.conversationId ?? undefined,
          contactId: appointment.contactId,
          valueMinor: confirmed ? appointment.estimatedValueMinor : null,
        },
        now,
      );

      const [contact] = await db.select(contacts, eq(contacts.id, appointment.contactId));
      const phoneToken = appointment.phoneEncrypted ?? contact?.phoneEncrypted ?? null;
      const phone = phoneToken ? decrypt(phoneToken) : null;
      const program = confirmed && deps.appUrl ? await getReferralProgram(db) : null;
      const referralLink =
        program && deps.appUrl
          ? await referralLinkFor(db, {
              contactId: appointment.contactId,
              locationId: appointment.locationId,
              appUrl: deps.appUrl,
              locale,
            })
          : null;
      if (!appointment.conversationId) return { phone, referralLink, message: null, target: null };

      let target: WhatsAppTarget | null;
      try {
        target = await whatsappTarget(db, appointment.conversationId);
        if (target) assertWindowOpen(target, now);
      } catch (e) {
        // Out of the 24-hour window or disconnected: the decision stands, the owner calls instead
        if (e instanceof DeliveryError) return { phone, referralLink, message: null, target: null };
        throw e;
      }
      const text = [
        CUSTOMER_TEXT[input.decision][locale](
          appointment.serviceSummary ?? "",
          formatAppointmentTime(appointment.startsAt, location?.timezone ?? "Europe/Istanbul", locale),
        ),
        program && referralLink
          ? REFERRAL_TEXT[locale](program.friendReward, program.referrerReward, referralLink)
          : null,
      ]
        .filter(Boolean)
        .join("\n\n");
      const [conversation] = await db.select(conversations, eq(conversations.id, appointment.conversationId));
      const [message] = await db.insert(messages, {
        conversationId: appointment.conversationId,
        role: "assistant",
        content: text,
        channel: conversation?.channel ?? "webchat",
        status: target ? "queued" : "sent",
        handledBy: "human",
        createdAt: now,
      });
      await db.update(
        conversations,
        { lastMessageAt: now },
        eq(conversations.id, appointment.conversationId),
      );
      return { phone, referralLink, message: message ? { id: message.id, text } : null, target };
    },
    database,
  );

  if (!prepared.message)
    return { notified: false, phone: prepared.phone, referralLink: prepared.referralLink };
  if (!prepared.target) return { notified: true, phone: prepared.phone, referralLink: prepared.referralLink };

  // 2. Deliver on WhatsApp outside the transaction
  const message = prepared.message;
  try {
    const sent = await (deps.send ?? sendWhatsAppText)(prepared.target.credentials, {
      to: prepared.target.to,
      text: message.text,
    });
    await withTenant(ctx, (db) => markSent(db, message.id, sent.messageId), database);
    return { notified: true, phone: prepared.phone, referralLink: prepared.referralLink };
  } catch {
    await withTenant(ctx, (db) => markFailed(db, message.id), database);
    return { notified: false, phone: prepared.phone, referralLink: prepared.referralLink };
  }
}
