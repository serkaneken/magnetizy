import { boolean, char, index, integer, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { billingProvider, invoiceStatus, plan, refundStatus, subscriptionStatus } from "./enums";

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    organizationId: organizationId(),
    provider: billingProvider("provider").notNull(),
    externalId: text("external_id"),
    plan: plan("plan").notNull(),
    status: subscriptionStatus("status").notNull(),
    priceMinor: integer("price_minor"),
    currency: char("currency", { length: 3 }).default("TRY").notNull(),
    currentPeriodStart: timestamptz("current_period_start"),
    currentPeriodEnd: timestamptz("current_period_end"),
    // Billed per location (see plans.includedLocations)
    locationCount: integer("location_count").default(1).notNull(),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
    // Start of the 30-day unconditional refund window
    firstPaidAt: timestamptz("first_paid_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("subscriptions_org_idx").on(t.organizationId),
    uniqueIndex("subscriptions_provider_external_uq").on(t.provider, t.externalId),
  ],
);

export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    organizationId: organizationId(),
    subscriptionId: uuid("subscription_id").references(() => subscriptions.id, { onDelete: "set null" }),
    provider: billingProvider("provider").notNull(),
    externalId: text("external_id"),
    amountMinor: integer("amount_minor").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    status: invoiceStatus("status").notNull(),
    paidAt: timestamptz("paid_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("invoices_org_idx").on(t.organizationId),
    uniqueIndex("invoices_provider_external_uq").on(t.provider, t.externalId),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    organizationId: organizationId(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    provider: billingProvider("provider").notNull(),
    externalId: text("external_id"),
    amountMinor: integer("amount_minor").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    status: refundStatus("status").default("requested").notNull(),
    reason: text("reason"),
    requestedAt: timestamptz("requested_at").defaultNow().notNull(),
    processedAt: timestamptz("processed_at"),
  },
  (t) => [index("refunds_org_idx").on(t.organizationId)],
);
