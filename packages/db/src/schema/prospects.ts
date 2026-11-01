import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz, updatedAt } from "./_columns";
import { organizations } from "./auth";
import { prospectStatus } from "./enums";
import { sectorGroups, sectorTemplates } from "./templates";

/**
 * Founder sales pipeline (platform-level, not tenant data).
 * Only public business contact info is stored here - no personal data.
 */
export const prospects = pgTable(
  "prospects",
  {
    id: id(),
    businessName: text("business_name").notNull(),
    sector: text("sector").notNull(),
    sectorGroupId: uuid("sector_group_id").references(() => sectorGroups.id),
    sectorTemplateId: uuid("sector_template_id").references(() => sectorTemplates.id),
    city: text("city"),
    district: text("district"),
    source: text("source"),
    status: prospectStatus("status").default("reached").notNull(),
    statusChangedAt: timestamptz("status_changed_at").defaultNow().notNull(),
    publicPhone: text("public_phone"),
    publicEmail: text("public_email"),
    website: text("website"),
    notes: text("notes"),
    // Google Places id: the only Places field Google allows to be stored indefinitely
    googlePlaceId: text("google_place_id").unique(),
    // Pre-visit assessment; shapes are validated by zod in packages/engines/src/founder/assessment.ts
    websiteScan: jsonb("website_scan").$type<Record<string, unknown>>(),
    mysteryTest: jsonb("mystery_test").$type<Record<string, unknown>>(),
    // Google profile snapshot with nearby competitors (cached at most 30 days)
    googleProfile: jsonb("google_profile").$type<Record<string, unknown>>(),
    // Demo business built for the visit (organizations.is_demo)
    demoOrganizationId: uuid("demo_organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    // One-time link that hands the demo over to the owner; only its keyed hash is stored
    handoverTokenHash: text("handover_token_hash").unique(),
    handoverExpiresAt: timestamptz("handover_expires_at"),
    // Set when the owner took the demo over; the same link then leads them back to sign in
    handoverClaimedAt: timestamptz("handover_claimed_at"),
    // Set once the prospect signs up
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("prospects_group_status_idx").on(t.sectorGroupId, t.status)],
);
