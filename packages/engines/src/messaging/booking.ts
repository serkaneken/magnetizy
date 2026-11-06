import type { ReplyOutput } from "@ai-asistan/ai";
import type { ScopedDb } from "@ai-asistan/db";
import { appointments, contacts } from "@ai-asistan/db/schema";
import { encrypt } from "@ai-asistan/shared/crypto";
import { and, eq } from "drizzle-orm";
import { isAfterHoursAt, recordEvent } from "../metrics/events";
import { isOpenAt, localTime, type ReplyContext } from "./context";
import { phoneKey } from "./referrals";

/**
 * Appointment requests the assistant collects in chat. The model proposes, our code decides:
 * services must exist in the catalog, the time must be in the future and inside opening hours,
 * and the value comes from the price list. The business confirms every request with one click.
 */

export type BookingChannel = "webchat" | "whatsapp";
/** How the request reached us: the assistant in chat, the booking form, or an open slot's link. */
export type BookingSource = "chat" | "form" | "open_slot";

export interface ValidBooking {
  catalogItemIds: string[];
  startsAt: Date;
  endsAt: Date;
  customerName: string;
  /** Digits only; null when the channel already knows the customer's number. */
  phone: string | null;
  /** "Saç kesimi + Fön" */
  summary: string;
  /** Sum of the listed prices; null when a service has no price. */
  valueMinor: number | null;
  /** The customer accepted a suggested add-on. */
  withAddOn: boolean;
}

export type BookingProblem =
  "unknown_service" | "bad_time" | "past" | "too_far" | "closed" | "missing_contact";

const MAX_DAYS_AHEAD = 90;
const DEFAULT_DURATION_MINUTES = 60;

/** "2026-11-03 15:00" at a location → the instant it means, honouring the zone's offset that day. */
export function zonedLocalToUtc(local: string, timezone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(asUtc);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
  // Offset of the zone at that moment; a second pass settles days when the offset changes
  let guess = asUtc;
  for (let i = 0; i < 2; i++) guess = asUtc - offsetMs(timezone, new Date(guess));
  return new Date(guess);
}

function offsetMs(timezone: string, at: Date): number {
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
  return wall - Math.floor(at.getTime() / 60_000) * 60_000;
}

export function validateBooking(
  raw: NonNullable<ReplyOutput["booking"]>,
  context: ReplyContext,
  { channel, now }: { channel: BookingChannel; now: Date },
): { booking: ValidBooking } | { problem: BookingProblem } {
  if (!servicesFor(context, raw.serviceIds)) return { problem: "unknown_service" };
  const startsAt = zonedLocalToUtc(raw.startsAt, context.location.timezone);
  if (!startsAt) return { problem: "bad_time" };
  if (startsAt.getTime() <= now.getTime()) return { problem: "past" };
  if (startsAt.getTime() > now.getTime() + MAX_DAYS_AHEAD * 86_400_000) return { problem: "too_far" };
  const local = localTime(context.location.timezone, startsAt);
  if (isOpenAt(context.location.workingHours, local.weekday, local.time) === false)
    return { problem: "closed" };
  return bookingAt(context, raw, startsAt, channel);
}

function servicesFor(context: ReplyContext, serviceIds: string[]) {
  const byId = new Map(context.catalog.map((c) => [c.id, c]));
  const items = [...new Set(serviceIds)].map((id) => byId.get(id));
  if (!items.length || items.some((i) => !i)) return null;
  return items.filter((i) => i !== undefined);
}

/**
 * The request for services at a time already checked: catalog services, the customer's name
 * (and phone on web chat), and the value from the price list.
 */
export function bookingAt(
  context: ReplyContext,
  raw: Pick<NonNullable<ReplyOutput["booking"]>, "serviceIds" | "customerName" | "phone">,
  startsAt: Date,
  channel: BookingChannel,
): { booking: ValidBooking } | { problem: BookingProblem } {
  const services = servicesFor(context, raw.serviceIds);
  if (!services) return { problem: "unknown_service" };
  const customerName = raw.customerName.trim().slice(0, 80);
  const phone = raw.phone?.replace(/[^\d]/g, "") ?? "";
  const needsPhone = channel === "webchat";
  if (customerName.length < 2 || (needsPhone && (phone.length < 10 || phone.length > 15))) {
    return { problem: "missing_contact" };
  }

  const minutes = services.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0) || DEFAULT_DURATION_MINUTES;
  const prices = services.map((s) => s.priceMinor);
  const addOnIds = new Set(services.map((s) => s.upsellItemId).filter(Boolean));
  return {
    booking: {
      catalogItemIds: services.map((s) => s.id),
      startsAt,
      endsAt: new Date(startsAt.getTime() + minutes * 60_000),
      customerName,
      phone: needsPhone ? phone : null,
      summary: services.map((s) => s.name).join(" + "),
      valueMinor: prices.every((p) => p !== null) ? prices.reduce((a, b) => a + b, 0) : null,
      withAddOn: services.some((s) => addOnIds.has(s.id)),
    },
  };
}

/**
 * Stores the request as a pending appointment. A customer who changes the time updates
 * their open request instead of creating a second one.
 */
export async function saveBookingRequest(
  db: ScopedDb,
  input: {
    conversationId: string;
    contactId: string;
    locationId: string;
    channel: BookingChannel;
    source?: BookingSource;
  },
  booking: ValidBooking,
  now: Date = new Date(),
): Promise<string> {
  const values = {
    catalogItemId: booking.catalogItemIds[0] ?? null,
    sourceChannel: input.channel,
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    customerName: booking.customerName,
    phoneEncrypted: booking.phone ? encrypt(booking.phone) : null,
    phoneHash: booking.phone ? phoneKey(booking.phone) : null,
    serviceSummary: booking.summary,
    estimatedValueMinor: booking.valueMinor,
  };
  const [open] = await db.select(
    appointments,
    and(eq(appointments.conversationId, input.conversationId), eq(appointments.status, "pending")),
  );
  let id: string;
  if (open) {
    await db.update(appointments, values, eq(appointments.id, open.id));
    id = open.id;
  } else {
    const [row] = await db.insert(appointments, {
      ...values,
      locationId: input.locationId,
      contactId: input.contactId,
      conversationId: input.conversationId,
      // "I caught this for you at 23:40": when the request came in, not when the appointment is
      isAfterHours: (await isAfterHoursAt(db, input.locationId, now)) ?? false,
    });
    if (!row) throw new Error("insert returned no row");
    id = row.id;
    await recordEvent(
      db,
      {
        type: "appointment_requested",
        locationId: input.locationId,
        conversationId: input.conversationId,
        contactId: input.contactId,
        valueMinor: booking.valueMinor,
        properties: { channel: input.channel, withAddOn: booking.withAddOn, source: input.source ?? "chat" },
      },
      now,
    );
  }
  // Name the customer in the inbox when they told us their name
  const [contact] = await db.select(contacts, eq(contacts.id, input.contactId));
  if (contact && !contact.displayName) {
    await db.update(contacts, { displayName: booking.customerName }, eq(contacts.id, input.contactId));
  }
  return id;
}
