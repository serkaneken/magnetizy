import { boolean, char, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";

export type WeeklyHours = Record<
  "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
  { open: string; close: string }[]
>;

/**
 * Branches of an organization. Every organization gets one default location on creation;
 * single-location businesses never see the concept in the UI.
 */
export const locations = pgTable(
  "locations",
  {
    id: id(),
    organizationId: organizationId(),
    name: text("name").notNull(),
    address: text("address"),
    city: text("city"),
    country: char("country", { length: 2 }).default("TR").notNull(),
    timezone: text("timezone").default("Europe/Istanbul").notNull(),
    workingHours: jsonb("working_hours").$type<WeeklyHours>(),
    phone: text("phone"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("locations_org_idx").on(t.organizationId)],
);

/** Required location reference. Locations are deactivated, never deleted while referenced (FK check runs at statement end, so org cascades still work). */
export const locationId = () =>
  uuid("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "no action" });

/** Optional location reference; null means "applies to every location of the organization". */
export const optionalLocationId = () =>
  uuid("location_id").references(() => locations.id, { onDelete: "no action" });
