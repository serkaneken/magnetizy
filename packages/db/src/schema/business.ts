import {
  boolean,
  char,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { optionalLocationId } from "./locations";
import { sectorTemplates } from "./templates";

export const businessProfiles = pgTable("business_profiles", {
  id: id(),
  organizationId: organizationId().unique(),
  sectorTemplateId: uuid("sector_template_id").references(() => sectorTemplates.id),
  displayName: text("display_name").notNull(),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  tone: text("tone"),
  // New customers per month the owner wants; drives the progress bar on the results screen
  monthlyGoal: integer("monthly_goal"),
  // The business's own booking system ("randevu programı"); when set, the assistant sends
  // customers there instead of collecting requests itself
  bookingUrl: text("booking_url"),
  // Gentle same-day reminder to customers who asked a price and did not book (inside WhatsApp's 24h window)
  followUpEnabled: boolean("follow_up_enabled").default(true).notNull(),
  // The business's own Google listing (place id may be stored indefinitely per Google's terms)
  googlePlaceId: text("google_place_id"),
  // Latest Google profile snapshot; Google allows caching place details for at most 30 days
  googleProfile: jsonb("google_profile").$type<Record<string, unknown>>(),
  // "#0f9d6b"; colors the hosted page and the chat widget
  brandColor: text("brand_color"),
  about: text("about"),
  onboardingAnswers: jsonb("onboarding_answers").$type<Record<string, unknown>>().default({}).notNull(),
  // "Approval mode": AI replies wait for one-click staff approval before sending
  approvalMode: boolean("approval_mode").default(false).notNull(),
  // "Bring a friend": what the friend gets on their first visit and what the customer who
  // brought them gets; both null = the program is off
  referralFriendReward: text("referral_friend_reward"),
  referralReferrerReward: text("referral_referrer_reward"),
  confidenceThreshold: real("confidence_threshold").default(0.7).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Brand-level settings. Address and working hours live on each location.
 */
/** Structured prices: the bot may only quote prices that come from this table. */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: id(),
    organizationId: organizationId(),
    locationId: optionalLocationId(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category"),
    // Minor units (kuruş / cents). priceMaxMinor set => price range.
    priceMinor: integer("price_minor"),
    priceMaxMinor: integer("price_max_minor"),
    currency: char("currency", { length: 3 }).default("TRY").notNull(),
    durationMinutes: integer("duration_minutes"),
    // An add-on the assistant suggests once with this service ("fön with a haircut")
    upsellItemId: uuid("upsell_item_id").references((): AnyPgColumn => catalogItems.id, {
      onDelete: "set null",
    }),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("catalog_items_org_idx").on(t.organizationId)],
);
