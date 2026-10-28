import { index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_columns";
import { organizationId } from "./_tenant";
import { locationId } from "./locations";
import { channel, connectionStatus } from "./enums";

export const channelConnections = pgTable(
  "channel_connections",
  {
    id: id(),
    organizationId: organizationId(),
    // Each location can have its own WhatsApp number
    locationId: locationId(),
    channel: channel("channel").notNull(),
    // WhatsApp phone_number_id / Instagram account id / webchat public widget key.
    // Inbound webhooks are routed to an organization by (channel, externalId).
    externalId: text("external_id").notNull(),
    displayName: text("display_name"),
    // AES-GCM encrypted JSON blob (access tokens etc.)
    credentialsEncrypted: text("credentials_encrypted"),
    status: connectionStatus("status").default("pending").notNull(),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("channel_connections_channel_external_uq").on(t.channel, t.externalId),
    index("channel_connections_org_idx").on(t.organizationId),
  ],
);
