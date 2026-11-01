import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, real, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { locationId } from "./locations";
import { users } from "./auth";
import { channelConnections } from "./channels";
import { contacts } from "./contacts";
import { channel, conversationStatus, handledBy, messageRole, messageStatus } from "./enums";

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    organizationId: organizationId(),
    // Resolved from the channel connection the message arrived on
    locationId: locationId(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    channel: channel("channel").notNull(),
    channelConnectionId: uuid("channel_connection_id").references(() => channelConnections.id, {
      onDelete: "set null",
    }),
    status: conversationStatus("status").default("open").notNull(),
    // The owner trying the assistant from the panel: excluded from the inbox, metrics and reports
    isTest: boolean("is_test").default(false).notNull(),
    // Who currently answers. "human" => AI stays silent (handoff).
    handledBy: handledBy("handled_by").default("ai").notNull(),
    assignedUserId: uuid("assigned_user_id").references(() => users.id, { onDelete: "set null" }),
    // WhatsApp 24h customer service window is measured from this timestamp
    lastInboundAt: timestamptz("last_inbound_at"),
    lastMessageAt: timestamptz("last_message_at"),
    closedAt: timestamptz("closed_at"),
    // At most one follow-up per conversation
    followUpSentAt: timestamptz("follow_up_sent_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("conversations_org_last_message_idx").on(t.organizationId, t.lastMessageAt),
    index("conversations_location_idx").on(t.locationId),
    index("conversations_contact_idx").on(t.contactId),
  ],
);

export interface ToolCallRecord {
  name: string;
  input: unknown;
  output?: unknown;
}

export const messages = pgTable(
  "messages",
  {
    id: id(),
    organizationId: organizationId(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: messageRole("role").notNull(),
    content: text("content").notNull(),
    channel: channel("channel").notNull(),
    // Provider message id; unique per channel for idempotent webhook processing
    externalMessageId: text("external_message_id"),
    status: messageStatus("status").notNull(),
    handledBy: handledBy("handled_by"),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    intent: text("intent"),
    confidence: real("confidence"),
    toolCalls: jsonb("tool_calls").$type<ToolCallRecord[]>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_org_created_idx").on(t.organizationId, t.createdAt),
    uniqueIndex("messages_channel_external_uq")
      .on(t.channel, t.externalMessageId)
      .where(sql`${t.externalMessageId} is not null`),
  ],
);
