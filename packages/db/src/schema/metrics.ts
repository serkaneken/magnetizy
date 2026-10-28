import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz } from "./_columns";
import { organizationId } from "./_tenant";
import { optionalLocationId } from "./locations";
import { trialReportKind } from "./enums";

/** Append-only event stream used to measure the trial "carrot". */
export const metricEvents = pgTable(
  "metric_events",
  {
    id: id(),
    organizationId: organizationId(),
    locationId: optionalLocationId(),
    type: text("type").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    conversationId: uuid("conversation_id"),
    contactId: uuid("contact_id"),
    value: real("value"),
    valueMinor: integer("value_minor"),
    isAfterHours: boolean("is_after_hours"),
    properties: jsonb("properties").$type<Record<string, unknown>>().default({}).notNull(),
  },
  (t) => [index("metric_events_org_type_time_idx").on(t.organizationId, t.type, t.occurredAt)],
);

export const trialReports = pgTable(
  "trial_reports",
  {
    id: id(),
    organizationId: organizationId(),
    // null = chain-wide summary report
    locationId: optionalLocationId(),
    kind: trialReportKind("kind").notNull(),
    periodStart: timestamptz("period_start").notNull(),
    periodEnd: timestamptz("period_end").notNull(),
    metrics: jsonb("metrics").$type<Record<string, unknown>>().notNull(),
    // One-sentence result shown at the top of the report
    headline: text("headline"),
    estimatedValueMinor: integer("estimated_value_minor"),
    sentAt: timestamptz("sent_at"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("trial_reports_org_location_kind_uq")
      .on(t.organizationId, t.locationId, t.kind)
      .nullsNotDistinct(),
  ],
);
