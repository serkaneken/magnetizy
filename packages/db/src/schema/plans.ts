import { boolean, char, integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { plan } from "./enums";

/**
 * Global (non-tenant) price list. Pricing is per location: the base price covers
 * includedLocations, every extra location adds extraLocationPriceMinor.
 */
export const plans = pgTable(
  "plans",
  {
    id: id(),
    slug: plan("slug").notNull(),
    nameTr: text("name_tr").notNull(),
    nameEn: text("name_en").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    basePriceMinor: integer("base_price_minor").notNull(),
    includedLocations: integer("included_locations").default(1).notNull(),
    extraLocationPriceMinor: integer("extra_location_price_minor").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("plans_slug_currency_uq").on(t.slug, t.currency)],
);
