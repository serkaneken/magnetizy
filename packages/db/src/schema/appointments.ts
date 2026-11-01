import { boolean, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { locationId } from "./locations";
import { catalogItems } from "./business";
import { contacts } from "./contacts";
import { conversations } from "./conversations";
import { appointmentStatus, channel, leadStatus } from "./enums";

export const appointments = pgTable(
  "appointments",
  {
    id: id(),
    organizationId: organizationId(),
    locationId: locationId(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    catalogItemId: uuid("catalog_item_id").references(() => catalogItems.id, { onDelete: "set null" }),
    sourceChannel: channel("source_channel"),
    startsAt: timestamptz("starts_at").notNull(),
    endsAt: timestamptz("ends_at").notNull(),
    status: appointmentStatus("status").default("pending").notNull(),
    // Captured outside business hours ("I caught this for you at 23:40")
    isAfterHours: boolean("is_after_hours").default(false).notNull(),
    estimatedValueMinor: integer("estimated_value_minor"),
    // As the customer gave it; the phone only where the channel has none (web chat), encrypted
    customerName: text("customer_name"),
    phoneEncrypted: text("phone_encrypted"),
    // "Saç kesimi + Fön": everything booked, including an accepted add-on
    serviceSummary: text("service_summary"),
    notes: text("notes"),
    externalCalendarEventId: text("external_calendar_event_id"),
    reminderSentAt: timestamptz("reminder_sent_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("appointments_org_starts_idx").on(t.organizationId, t.startsAt),
    index("appointments_location_starts_idx").on(t.locationId, t.startsAt),
  ],
);

export const leads = pgTable(
  "leads",
  {
    id: id(),
    organizationId: organizationId(),
    locationId: locationId(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    sourceChannel: channel("source_channel"),
    summary: text("summary").notNull(),
    status: leadStatus("status").default("new").notNull(),
    isAfterHours: boolean("is_after_hours").default(false).notNull(),
    estimatedValueMinor: integer("estimated_value_minor"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("leads_org_created_idx").on(t.organizationId, t.createdAt)],
);
