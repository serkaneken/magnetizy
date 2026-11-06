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
  catalogItems,
  contacts,
  conversations,
  locations,
  messages,
  openSlots,
} from "@ai-asistan/db/schema";
import { and, eq, gte, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { webPushNotifier, type Notifier } from "../notifications/push";
import { formatAppointmentTime } from "./appointments";
import {
  bookingAt,
  saveBookingRequest,
  validateBooking,
  zonedLocalToUtc,
  type BookingProblem,
} from "./booking";
import { loadReplyContext } from "./context";
import { attachReferral, ensureReferralCode, getReferralProgram, referralCodeSchema } from "./referrals";
import { findContact, findThread } from "./inbound";

/**
 * Appointments without the assistant: a booking form on the business's page, and "open slots",
 * free times the owner shares as a link ("tomorrow 14:00, blow-dry"). Both land in the same
 * request list the owner confirms with one click, and neither needs the model.
 */

const MAX_SLOT_DAYS_AHEAD = 30;
const ACTIVE = ["pending", "confirmed"] as const;

export type OpenSlotProblem = "unknown_service" | "bad_time" | "past" | "too_far";

export class OpenSlotError extends Error {
  constructor(readonly code: OpenSlotProblem | "not_found" | "taken") {
    super(code);
  }
}

/** Looks up a service the location offers: its own items and the organization-wide ones. */
async function findService(db: ScopedDb, locationId: string, catalogItemId: string) {
  const [item] = await db.select(
    catalogItems,
    and(
      eq(catalogItems.id, catalogItemId),
      or(isNull(catalogItems.locationId), eq(catalogItems.locationId, locationId)),
    ),
  );
  return item ?? null;
}

/**
 * Opens a free time for customers to take. The owner may open a time outside the usual hours
 * (they chose it), so only the date is checked. The same time and service twice is one slot.
 */
export async function createOpenSlot(
  db: ScopedDb,
  input: { locationId: string; catalogItemId: string; startsAt: string },
  now: Date = new Date(),
): Promise<string> {
  const [location] = await db.select(locations, eq(locations.id, input.locationId));
  if (!location) throw new OpenSlotError("not_found");
  if (!(await findService(db, input.locationId, input.catalogItemId))) {
    throw new OpenSlotError("unknown_service");
  }
  const startsAt = zonedLocalToUtc(input.startsAt, location.timezone);
  if (!startsAt) throw new OpenSlotError("bad_time");
  if (startsAt.getTime() <= now.getTime()) throw new OpenSlotError("past");
  if (startsAt.getTime() > now.getTime() + MAX_SLOT_DAYS_AHEAD * 86_400_000) {
    throw new OpenSlotError("too_far");
  }
  const [existing] = await db.select(
    openSlots,
    and(
      eq(openSlots.locationId, input.locationId),
      eq(openSlots.catalogItemId, input.catalogItemId),
      eq(openSlots.startsAt, startsAt),
      isNull(openSlots.closedAt),
    ),
  );
  if (existing) return existing.id;
  const [row] = await db.insert(openSlots, {
    locationId: input.locationId,
    catalogItemId: input.catalogItemId,
    startsAt,
  });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

export interface OpenSlotItem {
  id: string;
  locationId: string;
  startsAt: Date;
  timezone: string;
  serviceName: string;
  priceMinor: number | null;
  /** open: nobody yet; requested: waiting for the owner's click; booked: confirmed */
  state: "open" | "requested" | "booked";
  customerName: string | null;
}

/** Upcoming slots the owner opened, soonest first. */
export async function listOpenSlots(db: ScopedDb, now: Date = new Date()): Promise<OpenSlotItem[]> {
  const slots = await db.select(openSlots, and(isNull(openSlots.closedAt), gte(openSlots.startsAt, now)));
  if (!slots.length) return [];
  const ids = slots.map((s) => s.id);
  const [items, places, booked] = [
    await db.select(catalogItems, inArray(catalogItems.id, [...new Set(slots.map((s) => s.catalogItemId))])),
    await db.select(locations, inArray(locations.id, [...new Set(slots.map((s) => s.locationId))])),
    await db.select(
      appointments,
      and(inArray(appointments.openSlotId, ids), inArray(appointments.status, [...ACTIVE])),
    ),
  ];
  const itemById = new Map(items.map((i) => [i.id, i]));
  const locationById = new Map(places.map((l) => [l.id, l]));
  return slots
    .map((s) => {
      const appointment = booked.find((a) => a.openSlotId === s.id);
      return {
        id: s.id,
        locationId: s.locationId,
        startsAt: s.startsAt,
        timezone: locationById.get(s.locationId)?.timezone ?? "Europe/Istanbul",
        serviceName: itemById.get(s.catalogItemId)?.name ?? "",
        priceMinor: itemById.get(s.catalogItemId)?.priceMinor ?? null,
        state: !appointment
          ? ("open" as const)
          : appointment.status === "confirmed"
            ? ("booked" as const)
            : ("requested" as const),
        customerName: appointment?.customerName ?? null,
      };
    })
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** The owner takes a slot back; one somebody already asked for is answered on the requests list. */
export async function closeOpenSlot(db: ScopedDb, slotId: string, now: Date = new Date()): Promise<void> {
  const taken = await db.select(
    appointments,
    and(eq(appointments.openSlotId, slotId), inArray(appointments.status, [...ACTIVE])),
  );
  if (taken.length) throw new OpenSlotError("taken");
  const [closed] = await db.update(
    openSlots,
    { closedAt: now },
    and(eq(openSlots.id, slotId), isNull(openSlots.closedAt)),
  );
  if (!closed) throw new OpenSlotError("not_found");
}

/** What filling free times brought in: confirmed appointments booked through a slot's link. */
export async function openSlotResults(
  db: ScopedDb,
  since: Date,
): Promise<{ appointments: number; valueMinor: number }> {
  const rows = await db.select(
    appointments,
    and(
      isNotNull(appointments.openSlotId),
      eq(appointments.status, "confirmed"),
      gte(appointments.createdAt, since),
    ),
  );
  return {
    appointments: rows.length,
    valueMinor: rows.reduce((sum, a) => sum + (a.estimatedValueMinor ?? 0), 0),
  };
}

// --- Public side: the business's page --------------------------------------------------------

export interface PublicOpenSlot {
  id: string;
  serviceId: string;
  serviceName: string;
  priceMinor: number | null;
  currency: string;
  startsAt: Date;
  /** gone: closed by the owner or its time passed; taken: somebody asked for it first */
  state: "open" | "taken" | "gone";
}

async function slotState(
  db: ScopedDb,
  slot: typeof openSlots.$inferSelect,
  now: Date,
  conversationId: string | null,
): Promise<PublicOpenSlot["state"]> {
  if (slot.closedAt || slot.startsAt.getTime() <= now.getTime()) return "gone";
  const active = await db.select(
    appointments,
    and(eq(appointments.openSlotId, slot.id), inArray(appointments.status, [...ACTIVE])),
  );
  // The visitor's own request for this slot is theirs to change, not "taken"
  return active.some((a) => a.conversationId !== conversationId) ? "taken" : "open";
}

export async function loadOpenSlot(
  route: ChannelRoute,
  slotId: string,
  now: Date = new Date(),
  database: Database = getDb(),
): Promise<PublicOpenSlot | null> {
  if (!z.uuid().safeParse(slotId).success) return null;
  return withTenant(
    tenantForRoute(route),
    async (db) => {
      const [slot] = await db.select(
        openSlots,
        and(eq(openSlots.id, slotId), eq(openSlots.locationId, route.locationId)),
      );
      if (!slot) return null;
      const item = await findService(db, route.locationId, slot.catalogItemId);
      if (!item) return null;
      return {
        id: slot.id,
        serviceId: item.id,
        serviceName: item.name,
        priceMinor: item.priceMinor,
        currency: item.currency,
        startsAt: slot.startsAt,
        state: await slotState(db, slot, now, null),
      };
    },
    database,
  );
}

export const bookingFormSchema = z.object({
  serviceId: z.uuid(),
  /** Local time at the location, "YYYY-MM-DD HH:mm"; ignored for an open slot */
  startsAt: z.string().max(16),
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(10).max(20),
  slotId: z.uuid().nullable(),
  /** A customer's "bring a friend" code from the link this visitor came with */
  refCode: referralCodeSchema.nullable().optional(),
});
export type BookingForm = z.infer<typeof bookingFormSchema>;

export type BookingFormProblem = BookingProblem | "slot_taken" | "slot_gone" | "not_found";

type Submitted =
  | {
      ok: true;
      summary: string;
      when: string;
      valueMinor: number | null;
      notifyBody: string;
      conversationId: string;
    }
  | { problem: BookingFormProblem };

export type BookingFormResult =
  { ok: true; summary: string; when: string; valueMinor: number | null } | { problem: BookingFormProblem };

const FORM_TEXT = {
  request: {
    tr: (summary: string, when: string, name: string) => `📅 Randevu talebi: ${summary}, ${when} (${name})`,
    en: (summary: string, when: string, name: string) =>
      `📅 Appointment request: ${summary}, ${when} (${name})`,
  },
  received: {
    tr: "Talebinizi aldık 🙏 İşletme onaylayınca size buradan ve telefonla haber verilecek.",
    en: "We got your request 🙏 You'll hear back here and by phone once the business confirms it.",
  },
  notify: { title: "📅 Yeni randevu talebi", slotTitle: "🎯 Boş saatin doldu: yeni talep" },
} as const;

/**
 * A request from the booking form or an open slot's link. Our code checks everything the
 * assistant's requests go through (service, time, hours, name and phone); a slot also must
 * still be free. The request then waits in the owner's list like any other.
 */
export async function submitBookingForm(
  route: ChannelRoute,
  input: { visitorId: string; form: BookingForm; locale?: "tr" | "en" },
  deps: { db?: Database; notify?: Notifier; now?: Date } = {},
): Promise<BookingFormResult> {
  const database = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const locale = input.locale ?? "tr";
  const ctx = tenantForRoute(route);
  const { form } = input;

  const result = await withTenant(
    ctx,
    async (db, tx): Promise<Submitted> => {
      const context = await loadReplyContext(db, tx, route.locationId);
      if (!context) return { problem: "not_found" as const };
      const known = await findContact(db, { kind: "visitor", visitorId: input.visitorId }, false);
      const thread = known
        ? await findThread(db, route, { contactId: known.id, channel: "webchat" }, false)
        : null;

      let checked: ReturnType<typeof bookingAt>;
      if (form.slotId) {
        // Lock the slot: two customers sending at once cannot both take it
        const [slot] = await tx
          .select()
          .from(openSlots)
          .where(
            and(
              eq(openSlots.id, form.slotId),
              eq(openSlots.organizationId, route.organizationId),
              eq(openSlots.locationId, route.locationId),
            ),
          )
          .for("update");
        if (!slot) return { problem: "slot_gone" as const };
        const state = await slotState(db, slot, now, thread?.id ?? null);
        if (state === "taken") return { problem: "slot_taken" as const };
        if (state === "gone") return { problem: "slot_gone" as const };
        // The owner chose this time and service: the usual opening hours do not apply to it
        checked = bookingAt(
          context,
          { serviceIds: [slot.catalogItemId], customerName: form.name, phone: form.phone },
          slot.startsAt,
          "webchat",
        );
      } else {
        checked = validateBooking(
          {
            serviceIds: [form.serviceId],
            startsAt: form.startsAt,
            customerName: form.name,
            phone: form.phone,
          },
          context,
          { channel: "webchat", now },
        );
      }
      if ("problem" in checked) return { problem: checked.problem };
      const { booking } = checked;

      const contact = known ?? (await findContact(db, { kind: "visitor", visitorId: input.visitorId }, true));
      if (!contact) throw new Error("contact not created");
      // Reopens a closed thread or starts the first one
      const conversation = await findThread(db, route, { contactId: contact.id, channel: "webchat" }, true);
      if (!conversation) throw new Error("conversation not created");
      const appointmentId = await saveBookingRequest(
        db,
        {
          conversationId: conversation.id,
          contactId: contact.id,
          locationId: route.locationId,
          channel: "webchat",
          source: form.slotId ? "open_slot" : "form",
        },
        booking,
        now,
      );
      // A changed request moves to (or off) the slot with it
      await db.update(appointments, { openSlotId: form.slotId }, eq(appointments.id, appointmentId));
      if (form.refCode && booking.phone) {
        await attachReferral(
          db,
          {
            code: form.refCode,
            friendContactId: contact.id,
            appointmentId,
            locationId: route.locationId,
            phone: booking.phone,
          },
          now,
        );
      }

      // The request and our receipt show in the chat and the inbox like any conversation
      const when = formatAppointmentTime(booking.startsAt, context.location.timezone, locale);
      await db.insert(messages, [
        {
          conversationId: conversation.id,
          role: "customer",
          content: FORM_TEXT.request[locale](booking.summary, when, booking.customerName),
          channel: "webchat",
          status: "received",
          createdAt: now,
        },
        {
          conversationId: conversation.id,
          role: "assistant",
          content: FORM_TEXT.received[locale],
          channel: "webchat",
          status: "sent",
          createdAt: new Date(now.getTime() + 1),
        },
      ]);
      await db.update(
        conversations,
        { lastInboundAt: now, lastMessageAt: new Date(now.getTime() + 1) },
        eq(conversations.id, conversation.id),
      );
      if (!contact.displayName) {
        await db.update(contacts, { displayName: booking.customerName }, eq(contacts.id, contact.id));
      }
      return {
        ok: true as const,
        summary: booking.summary,
        when,
        valueMinor: booking.valueMinor,
        notifyBody: `${booking.customerName} · ${booking.summary} · ${formatAppointmentTime(booking.startsAt, context.location.timezone, "tr")}`,
        conversationId: conversation.id,
      };
    },
    database,
  );

  if (!("ok" in result)) return result;
  // Tell the business after the commit, outside any transaction
  await (deps.notify ?? webPushNotifier(undefined, { db: deps.db }))(ctx, {
    locationId: route.locationId,
    title: form.slotId ? FORM_TEXT.notify.slotTitle : FORM_TEXT.notify.title,
    body: result.notifyBody,
    url: "/tr/appointments",
    tag: `booking-${result.conversationId}`,
  });
  return { ok: true, summary: result.summary, when: result.when, valueMinor: result.valueMinor };
}

export interface VisitorBooking {
  status: "pending" | "confirmed";
  summary: string;
  when: string;
  /** Once confirmed, and while the business runs "bring a friend": the customer's own code */
  referral: { code: string; friendReward: string; referrerReward: string } | null;
}

/** The visitor's upcoming request on this page, so coming back shows where it stands. */
export async function loadVisitorBooking(
  route: ChannelRoute,
  visitorId: string,
  locale: "tr" | "en" = "tr",
  now: Date = new Date(),
  database: Database = getDb(),
): Promise<VisitorBooking | null> {
  return withTenant(
    tenantForRoute(route),
    async (db) => {
      const contact = await findContact(db, { kind: "visitor", visitorId }, false);
      if (!contact) return null;
      const rows = await db.select(
        appointments,
        and(
          eq(appointments.contactId, contact.id),
          eq(appointments.locationId, route.locationId),
          inArray(appointments.status, [...ACTIVE]),
          gte(appointments.startsAt, now),
        ),
      );
      const latest = rows.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
      if (!latest) return null;
      const [location] = await db.select(locations, eq(locations.id, route.locationId));
      const program = latest.status === "confirmed" ? await getReferralProgram(db) : null;
      return {
        status: latest.status as VisitorBooking["status"],
        summary: latest.serviceSummary ?? "",
        when: formatAppointmentTime(latest.startsAt, location?.timezone ?? "Europe/Istanbul", locale),
        referral: program ? { code: await ensureReferralCode(db, contact.id), ...program } : null,
      };
    },
    database,
  );
}
