import { sql } from "drizzle-orm";
import { boolean, index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { iysStatus } from "./enums";

/**
 * End customers of a business. Identifiers are stored as keyed hashes for lookup and,
 * where we must message the person back, AES-GCM encrypted for sending.
 */
export const contacts = pgTable(
  "contacts",
  {
    id: id(),
    organizationId: organizationId(),
    displayName: text("display_name"),
    phoneHash: text("phone_hash"),
    phoneEncrypted: text("phone_encrypted"),
    emailHash: text("email_hash"),
    emailEncrypted: text("email_encrypted"),
    instagramIdHash: text("instagram_id_hash"),
    webchatVisitorId: text("webchat_visitor_id"),
    locale: text("locale"),
    // Personal "bring a friend" code in the customer's link; made when they first get one
    referralCode: text("referral_code"),

    consentKvkk: boolean("consent_kvkk").default(false).notNull(),
    consentKvkkAt: timestamptz("consent_kvkk_at"),
    consentMarketing: boolean("consent_marketing").default(false).notNull(),
    consentMarketingAt: timestamptz("consent_marketing_at"),
    iysStatus: iysStatus("iys_status").default("unknown").notNull(),
    iysCheckedAt: timestamptz("iys_checked_at"),

    lastInboundAt: timestamptz("last_inbound_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("contacts_org_idx").on(t.organizationId),
    uniqueIndex("contacts_org_phone_uq")
      .on(t.organizationId, t.phoneHash)
      .where(sql`${t.phoneHash} is not null`),
    uniqueIndex("contacts_org_instagram_uq")
      .on(t.organizationId, t.instagramIdHash)
      .where(sql`${t.instagramIdHash} is not null`),
    uniqueIndex("contacts_org_referral_code_uq")
      .on(t.organizationId, t.referralCode)
      .where(sql`${t.referralCode} is not null`),
    uniqueIndex("contacts_org_webchat_uq")
      .on(t.organizationId, t.webchatVisitorId)
      .where(sql`${t.webchatVisitorId} is not null`),
  ],
);
