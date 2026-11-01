import { maskPii } from "@ai-asistan/ai";
import { getDb, tenantForRoute, withTenant, type ChannelRoute, type ScopedDb } from "@ai-asistan/db";
import { contacts, conversations, locations, messages } from "@ai-asistan/db/schema";
import { encrypt, lookupHash } from "@ai-asistan/shared/crypto";
import { and, eq } from "drizzle-orm";
import { recordEvent } from "../metrics/events";
import { webPushNotifier, type Notifier } from "../notifications/push";
import { formatAppointmentTime } from "./appointments";
import { saveBookingRequest } from "./booking";
import { replyToCustomer, type ReplyDecision, type ReplyDeps } from "./reply";
import { listChatMessages, recordExchange, toHistory, type TestChatMessage } from "./test-chat";

/**
 * One customer message on any channel, through the same pipeline: find the customer and their
 * single thread, process each provider message once, answer or stay silent while a person has
 * taken over, record metric events. Sending the reply is the channel's job.
 */

export type InboundChannel = "webchat" | "whatsapp";

export type InboundContact =
  | { kind: "visitor"; visitorId: string }
  /** Digits only, as WhatsApp sends it (wa_id). Stored encrypted; looked up by keyed hash. */
  | { kind: "phone"; phone: string; name: string | null };

export interface InboundInput {
  channel: InboundChannel;
  contact: InboundContact;
  message: string;
  /** Photos, voice notes and the like: acknowledged and handed to a person. */
  kind?: "text" | "unsupported";
  /** The provider's message id; a repeated delivery of the same id is ignored. */
  externalMessageId?: string;
  locale?: "tr" | "en";
}

export interface InboundResult {
  conversationId: string;
  duplicate: boolean;
  /** The assistant's message to deliver on the channel; null when it stays silent. */
  reply: { messageId: string; text: string } | null;
  messages: TestChatMessage[];
}

const UNSUPPORTED_REPLY = {
  tr: "Şu an yalnızca yazılı mesajları okuyabiliyorum; mesajınızı işletmeye iletiyorum.",
  en: "I can only read text messages for now; I'm passing yours on to the business.",
} as const;
const UNSUPPORTED_PLACEHOLDER = "[desteklenmeyen mesaj türü]";

export async function findContact(db: ScopedDb, contact: InboundContact, create: boolean) {
  if (contact.kind === "visitor") {
    const [found] = await db.select(contacts, eq(contacts.webchatVisitorId, contact.visitorId));
    if (found || !create) return found ?? null;
    return (await db.insert(contacts, { webchatVisitorId: contact.visitorId }))[0] ?? null;
  }
  const phoneHash = lookupHash(contact.phone);
  const [found] = await db.select(contacts, eq(contacts.phoneHash, phoneHash));
  if (found || !create) return found ?? null;
  return (
    (
      await db.insert(contacts, {
        phoneHash,
        phoneEncrypted: encrypt(contact.phone),
        displayName: contact.name,
      })
    )[0] ?? null
  );
}

/**
 * The customer's single thread at this location, like WhatsApp: a closed conversation reopens
 * when the customer writes again, instead of starting a new one in the inbox.
 */
export async function findThread(
  db: ScopedDb,
  route: ChannelRoute,
  input: { contactId: string; channel: InboundChannel },
  create: boolean,
) {
  const existing = await db.select(
    conversations,
    and(
      eq(conversations.contactId, input.contactId),
      eq(conversations.locationId, route.locationId),
      eq(conversations.isTest, false),
    ),
  );
  const latest = existing.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (latest?.status === "closed" && create) {
    const [reopened] = await db.update(
      conversations,
      { status: "open", handledBy: "ai", assignedUserId: null, closedAt: null },
      eq(conversations.id, latest.id),
    );
    return reopened ?? latest;
  }
  if (latest || !create) return latest ?? null;
  const [conversation] = await db.insert(conversations, {
    contactId: input.contactId,
    locationId: route.locationId,
    channel: input.channel,
    channelConnectionId: route.connectionId,
  });
  return conversation ?? null;
}

function unsupportedDecision(locale: "tr" | "en"): ReplyDecision {
  return {
    action: "handoff",
    text: UNSUPPORTED_REPLY[locale],
    reason: "unsupported_message",
    detail: null,
    intent: null,
    confidence: null,
    sources: [],
    customerMessage: UNSUPPORTED_PLACEHOLDER,
    pii: [],
    booking: null,
    missingInfo: null,
    sentBookingLink: false,
  };
}

export interface InboundDeps extends ReplyDeps {
  /** Tells the business's people; web push by default (a no-op until VAPID keys are set). */
  notify?: Notifier;
}

// Turkish for now: the panel's first market; the owner's own locale comes with user settings
const NOTIFY_TEXT = {
  booking: { title: "📅 Yeni randevu talebi" },
  waiting: { title: "💬 Müşteri cevabını bekliyor" },
} as const;

export async function handleInbound(
  route: ChannelRoute,
  input: InboundInput,
  deps: InboundDeps,
): Promise<InboundResult> {
  const notify = deps.notify ?? webPushNotifier(undefined, { db: deps.db });
  const ctx = tenantForRoute(route);
  const database = deps.db ?? getDb();
  const locale = input.locale ?? "tr";

  // 1. Read: customer, thread, history; and drop provider retries of a message we already have
  const prepared = await withTenant(
    ctx,
    async (db) => {
      if (input.externalMessageId) {
        const [seen] = await db.select(
          messages,
          and(eq(messages.channel, input.channel), eq(messages.externalMessageId, input.externalMessageId)),
        );
        if (seen) return { duplicate: true as const, conversationId: seen.conversationId };
      }
      const contact = await findContact(db, input.contact, true);
      if (!contact) throw new Error("contact not created");
      const conversation = await findThread(
        db,
        route,
        { contactId: contact.id, channel: input.channel },
        true,
      );
      if (!conversation) throw new Error("conversation not created");
      return { duplicate: false as const, conversation, chat: await listChatMessages(db, conversation.id) };
    },
    database,
  );
  if (prepared.duplicate) {
    const chat = await withTenant(ctx, (db) => listChatMessages(db, prepared.conversationId), database);
    return { conversationId: prepared.conversationId, duplicate: true, reply: null, messages: chat };
  }
  const { conversation } = prepared;
  const event = {
    locationId: route.locationId,
    conversationId: conversation.id,
    contactId: conversation.contactId,
  };

  // A person has taken over: store and wait in the inbox, the assistant stays silent
  if (conversation.handledBy === "human") {
    const chat = await withTenant(
      ctx,
      async (db) => {
        const now = new Date();
        await db.insert(messages, {
          conversationId: conversation.id,
          role: "customer",
          content: input.kind === "unsupported" ? UNSUPPORTED_PLACEHOLDER : maskPii(input.message).text,
          channel: input.channel,
          externalMessageId: input.externalMessageId ?? null,
          status: "received",
          // Message times all come from the app clock so the thread can't reorder
          createdAt: now,
        });
        await db.update(
          conversations,
          { lastInboundAt: now, lastMessageAt: now },
          eq(conversations.id, conversation.id),
        );
        await recordEvent(db, {
          ...event,
          type: "message_received",
          properties: { channel: input.channel, handledBy: "human" },
        });
        return listChatMessages(db, conversation.id);
      },
      database,
    );
    await notify(ctx, {
      locationId: route.locationId,
      title: NOTIFY_TEXT.waiting.title,
      body:
        input.kind === "unsupported" ? UNSUPPORTED_PLACEHOLDER : maskPii(input.message).text.slice(0, 120),
      url: `/tr/inbox/${conversation.id}`,
      tag: `conversation-${conversation.id}`,
    });
    return { conversationId: conversation.id, duplicate: false, reply: null, messages: chat };
  }

  // 2. Model and embeddings run outside any transaction
  const decision =
    input.kind === "unsupported"
      ? unsupportedDecision(locale)
      : await replyToCustomer(
          ctx,
          {
            locationId: route.locationId,
            message: input.message,
            history: toHistory(prepared.chat),
            locale,
            channel: input.channel,
          },
          deps,
        );

  // 3. Write
  const result = await withTenant(
    ctx,
    async (db) => {
      const replyId = await recordExchange(db, conversation.id, decision, {
        channel: input.channel,
        externalMessageId: input.externalMessageId,
        // Web chat shows the reply as soon as it is stored; other channels deliver it afterwards
        assistantStatus: input.channel === "webchat" ? "sent" : "queued",
      });
      await recordEvent(db, { ...event, type: "message_received", properties: { channel: input.channel } });
      await recordEvent(db, {
        ...event,
        type: decision.action === "reply" ? "ai_replied" : "handed_off",
        properties: { intent: decision.intent, reason: decision.reason, channel: input.channel },
      });
      if (decision.sentBookingLink) {
        await recordEvent(db, {
          ...event,
          type: "booking_link_sent",
          properties: { channel: input.channel },
        });
      }
      if (decision.booking) {
        await saveBookingRequest(
          db,
          {
            conversationId: conversation.id,
            contactId: conversation.contactId,
            locationId: route.locationId,
            channel: input.channel,
          },
          decision.booking,
          deps.now,
        );
      }
      if (decision.action === "handoff") {
        // The business answers from here on; the assistant stays quiet in this conversation
        await db.update(
          conversations,
          { handledBy: "human", status: "pending_human" },
          eq(conversations.id, conversation.id),
        );
      }
      const [location] = await db.select(locations, eq(locations.id, route.locationId));
      return {
        conversationId: conversation.id,
        duplicate: false,
        reply: { messageId: replyId, text: decision.text },
        messages: await listChatMessages(db, conversation.id),
        timezone: location?.timezone ?? "Europe/Istanbul",
      };
    },
    database,
  );

  // 4. Tell the business, after the commit, outside any transaction
  const { timezone, ...inbound } = result;
  if (decision.booking) {
    const b = decision.booking;
    await notify(ctx, {
      locationId: route.locationId,
      title: NOTIFY_TEXT.booking.title,
      body: `${b.customerName} · ${b.summary} · ${formatAppointmentTime(b.startsAt, timezone, "tr")}`,
      url: "/tr/appointments",
      tag: `booking-${conversation.id}`,
    });
  } else if (decision.action === "handoff") {
    await notify(ctx, {
      locationId: route.locationId,
      title: NOTIFY_TEXT.waiting.title,
      body: decision.customerMessage.slice(0, 120),
      url: `/tr/inbox/${conversation.id}`,
      tag: `conversation-${conversation.id}`,
    });
  }
  return inbound;
}
