import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "./_columns";
import { organizationId } from "./_tenant";
import { users } from "./auth";

/**
 * A member's browser or phone that accepted web push notifications ("new appointment
 * request"). One user can have several devices; a device belongs to one organization.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    organizationId: organizationId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    // The browser's public key and auth secret; they encrypt the payload for that device only
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("push_subscriptions_org_endpoint_uq").on(t.organizationId, t.endpoint),
    index("push_subscriptions_user_idx").on(t.userId),
  ],
);
