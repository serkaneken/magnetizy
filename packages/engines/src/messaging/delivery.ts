import { canSendFreeform, type StatusUpdate, type WhatsAppCredentials } from "@ai-asistan/channels";
import type { ScopedDb } from "@ai-asistan/db";
import { channelConnections, contacts, conversations, messages } from "@ai-asistan/db/schema";
import { decrypt, encrypt } from "@ai-asistan/shared/crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

/** What a business enters to connect its WhatsApp Business number (Cloud API). */
export const whatsappConnectionSchema = z.object({
  phoneNumberId: z
    .string()
    .trim()
    .regex(/^\d{6,20}$/),
  accessToken: z.string().trim().min(20).max(1000),
  displayPhone: z.string().trim().max(30).optional(),
});
export type WhatsAppConnectionInput = z.infer<typeof whatsappConnectionSchema>;

const storedCredentials = z.object({ accessToken: z.string() });

export class DeliveryError extends Error {
  constructor(readonly code: "number_in_use" | "not_connected" | "window_closed") {
    super(code);
  }
}

export async function getWhatsAppConnection(db: ScopedDb, locationId: string) {
  const [row] = await db.select(
    channelConnections,
    and(eq(channelConnections.channel, "whatsapp"), eq(channelConnections.locationId, locationId)),
  );
  return row ?? null;
}

/**
 * Connects (or updates) a location's WhatsApp number. The access token is stored encrypted;
 * a number can belong to one business only (unique channel + phone_number_id).
 */
export async function connectWhatsApp(db: ScopedDb, locationId: string, input: WhatsAppConnectionInput) {
  const credentialsEncrypted = encrypt(JSON.stringify({ accessToken: input.accessToken }));
  const existing = await getWhatsAppConnection(db, locationId);
  try {
    if (existing) {
      const [row] = await db.update(
        channelConnections,
        {
          externalId: input.phoneNumberId,
          displayName: input.displayPhone ?? null,
          credentialsEncrypted,
          status: "active",
          lastError: null,
        },
        eq(channelConnections.id, existing.id),
      );
      return row ?? existing;
    }
    const [row] = await db.insert(channelConnections, {
      locationId,
      channel: "whatsapp",
      externalId: input.phoneNumberId,
      displayName: input.displayPhone ?? null,
      credentialsEncrypted,
      status: "active",
    });
    if (!row) throw new Error("insert returned no row");
    return row;
  } catch (e) {
    // channel_connections_channel_external_uq: another business already connected this number
    const code = (e as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") throw new DeliveryError("number_in_use");
    throw e;
  }
}

export interface WhatsAppTarget {
  to: string;
  credentials: WhatsAppCredentials;
  lastInboundAt: Date | null;
}

/** Recipient and decrypted credentials for a WhatsApp conversation; null for other channels. */
export async function whatsappTarget(db: ScopedDb, conversationId: string): Promise<WhatsAppTarget | null> {
  const [conversation] = await db.select(conversations, eq(conversations.id, conversationId));
  if (conversation?.channel !== "whatsapp") return null;
  const [contact] = await db.select(contacts, eq(contacts.id, conversation.contactId));
  const connection = conversation.channelConnectionId
    ? (await db.select(channelConnections, eq(channelConnections.id, conversation.channelConnectionId)))[0]
    : await getWhatsAppConnection(db, conversation.locationId);
  if (!contact?.phoneEncrypted || !connection?.credentialsEncrypted || connection.status !== "active") {
    throw new DeliveryError("not_connected");
  }
  const { accessToken } = storedCredentials.parse(JSON.parse(decrypt(connection.credentialsEncrypted)));
  return {
    to: decrypt(contact.phoneEncrypted),
    credentials: { phoneNumberId: connection.externalId, accessToken },
    lastInboundAt: conversation.lastInboundAt,
  };
}

/** Meta's 24-hour rule, enforced before anything is sent. */
export function assertWindowOpen(target: WhatsAppTarget, now: Date = new Date()): void {
  if (!canSendFreeform(target.lastInboundAt, now)) throw new DeliveryError("window_closed");
}

export async function markSent(db: ScopedDb, messageId: string, externalMessageId: string): Promise<void> {
  await db.update(messages, { status: "sent", externalMessageId }, eq(messages.id, messageId));
}

export async function markFailed(db: ScopedDb, messageId: string): Promise<void> {
  await db.update(messages, { status: "failed" }, eq(messages.id, messageId));
}

const STATUS_ORDER = { queued: 0, sent: 1, delivered: 2, read: 3 } as const;

/** Delivery receipts from the provider; a late "delivered" never overwrites "read". */
export async function applyStatusUpdate(db: ScopedDb, update: StatusUpdate): Promise<void> {
  const [message] = await db.select(
    messages,
    and(eq(messages.channel, "whatsapp"), eq(messages.externalMessageId, update.messageId)),
  );
  if (!message) return;
  if (update.status === "failed") {
    await db.update(messages, { status: "failed" }, eq(messages.id, message.id));
    return;
  }
  const current = STATUS_ORDER[message.status as keyof typeof STATUS_ORDER] ?? 0;
  if (STATUS_ORDER[update.status] > current) {
    await db.update(messages, { status: update.status }, eq(messages.id, message.id));
  }
}
