import type { ScopedDb } from "@ai-asistan/db";
import { locations, metricEvents } from "@ai-asistan/db/schema";
import { eq } from "drizzle-orm";
import { isOpenAt, localTime } from "../messaging/context";

/**
 * The trial "carrot" is computed from this append-only stream, never from guesses.
 * Add a type here before emitting it, so reports know every event that can exist.
 */
export const METRIC_EVENTS = [
  "message_received",
  "ai_replied",
  "handed_off",
  "staff_replied",
  "conversation_taken_over",
  "conversation_returned_to_ai",
  /** The assistant collected an appointment request (valueMinor: listed price) */
  "appointment_requested",
  "appointment_confirmed",
  "appointment_declined",
  /** Same-day reminder to a customer who asked a price and did not book */
  "follow_up_sent",
  /** Sent to the business's own booking page (businesses with a booking system) */
  "booking_link_sent",
] as const;
export type MetricEvent = (typeof METRIC_EVENTS)[number];

export interface EventInput {
  type: MetricEvent;
  locationId: string;
  conversationId?: string;
  contactId?: string;
  valueMinor?: number | null;
  properties?: Record<string, unknown>;
}

/** Outside the location's opening hours, in its own timezone. Null when hours are unknown. */
export async function isAfterHoursAt(db: ScopedDb, locationId: string, at: Date): Promise<boolean | null> {
  const [location] = await db.select(locations, eq(locations.id, locationId));
  if (!location?.workingHours) return null;
  const local = localTime(location.timezone, at);
  const open = isOpenAt(location.workingHours, local.weekday, local.time);
  return open === null ? null : !open;
}

export async function recordEvent(db: ScopedDb, event: EventInput, at: Date = new Date()): Promise<void> {
  await db.insert(metricEvents, {
    type: event.type,
    locationId: event.locationId,
    conversationId: event.conversationId ?? null,
    contactId: event.contactId ?? null,
    valueMinor: event.valueMinor ?? null,
    occurredAt: at,
    isAfterHours: await isAfterHoursAt(db, event.locationId, at),
    properties: event.properties ?? {},
  });
}
