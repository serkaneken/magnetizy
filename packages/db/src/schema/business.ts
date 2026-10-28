import { boolean, char, index, integer, jsonb, pgTable, real, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { sectorTemplates } from "./templates";

export type WeeklyHours = Record<
  "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
  { open: string; close: string }[]
>;

export const businessProfiles = pgTable("business_profiles", {
  id: id(),
  organizationId: organizationId().unique(),
  sectorTemplateId: uuid("sector_template_id").references(() => sectorTemplates.id),
  displayName: text("display_name").notNull(),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  address: text("address"),
  workingHours: jsonb("working_hours").$type<WeeklyHours>(),
  tone: text("tone"),
  about: text("about"),
  onboardingAnswers: jsonb("onboarding_answers").$type<Record<string, unknown>>().default({}).notNull(),
  // "Approval mode": AI replies wait for one-click staff approval before sending
  approvalMode: boolean("approval_mode").default(false).notNull(),
  confidenceThreshold: real("confidence_threshold").default(0.7).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Structured prices: the bot may only quote prices that come from this table. */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: id(),
    organizationId: organizationId(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category"),
    // Minor units (kuruş / cents). priceMaxMinor set => price range.
    priceMinor: integer("price_minor"),
    priceMaxMinor: integer("price_max_minor"),
    currency: char("currency", { length: 3 }).default("TRY").notNull(),
    durationMinutes: integer("duration_minutes"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("catalog_items_org_idx").on(t.organizationId)],
);
