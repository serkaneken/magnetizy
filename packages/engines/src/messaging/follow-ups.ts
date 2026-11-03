import { sendWhatsAppText } from "@ai-asistan/channels";
import { getDb, getSystemDb, withSystemAccess, withTenant, type Database } from "@ai-asistan/db";
import { appointments, conversations, messages } from "@ai-asistan/db/schema";
import { Queue } from "bullmq";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { redisConnection } from "../knowledge/queue";
import { recordEvent } from "../metrics/events";
import { localTime } from "./context";
import {
  assertWindowOpen,
  DeliveryError,
  markFailed,
  markSent,
  whatsappTarget,
  type WhatsAppTarget,
} from "./delivery";

/**
 * One gentle reminder to a customer who asked a price or about booking and then went quiet:
 * "I can set up a day and time for you." Sent once per conversation, between 2 and 20 hours
 * after their last message (inside WhatsApp's 24-hour window, so no template is needed),
 * only in daytime at the location, and only while the assistant is handling the chat.
 */

export const FOLLOW_UP_AFTER_MS = 2 * 60 * 60 * 1000;
export const FOLLOW_UP_UNTIL_MS = 20 * 60 * 60 * 1000;
const DAYTIME = { from: "09:00", until: "21:00" };
const BATCH = 200;

const FOLLOW_UP_TEXT = {
  tr: "Merhaba! Sorduğunuz hizmet için size uygun bir gün ve saat ayarlayabilirim. Hangi gün size uyar?",
  en: "Hi! I can set up a day and time for the service you asked about. Which day works for you?",
} as const;

// Businesses with their own booking system take bookings there, so the reminder carries that link
const FOLLOW_UP_WITH_LINK = {
  tr: (url: string) =>
    `Merhaba! Sorduğunuz hizmet için size uygun saati buradan kendiniz seçebilirsiniz: ${url}`,
  en: (url: string) => `Hi! You can pick a time that suits you for the service you asked about here: ${url}`,
} as const;

const candidateSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  location_id: z.uuid(),
  contact_id: z.uuid(),
  timezone: z.string(),
  locale: z.string().nullable(),
  booking_url: z.string().nullable(),
});

/** Conversations due a follow-up, across businesses (the worker's batch job). */
export async function findFollowUpCandidates(now: Date, database: Database = getSystemDb()) {
  const from = new Date(now.getTime() - FOLLOW_UP_UNTIL_MS);
  const until = new Date(now.getTime() - FOLLOW_UP_AFTER_MS);
  const rows = await withSystemAccess(
    "follow-up batch: find conversations whose customer asked a price and did not book",
    (tx) =>
      tx.execute(sql`
        select c.id, c.organization_id, c.location_id, c.contact_id, l.timezone, ct.locale, bp.booking_url
        from conversations c
        join locations l on l.id = c.location_id
        join contacts ct on ct.id = c.contact_id
        join business_profiles bp on bp.organization_id = c.organization_id
        where c.is_test = false
          and c.status = 'open'
          and c.handled_by = 'ai'
          and c.follow_up_sent_at is null
          and c.last_inbound_at >= ${from.toISOString()}::timestamptz
          and c.last_inbound_at <= ${until.toISOString()}::timestamptz
          and bp.follow_up_enabled
          and not exists (select 1 from appointments a where a.conversation_id = c.id)
          and (
            select m.intent from messages m
            where m.conversation_id = c.id and m.role = 'assistant'
            order by m.created_at desc limit 1
          ) in ('price', 'booking')
        order by c.last_inbound_at
        limit ${BATCH}
      `),
    {},
    database,
  );
  return z.array(candidateSchema).parse(rows.rows ?? rows);
}

export interface FollowUpDeps {
  db?: Database;
  systemDb?: Database;
  send?: typeof sendWhatsAppText;
  now?: Date;
}

/** Sends due follow-ups; returns how many customers were reminded. */
export async function sendDueFollowUps(deps: FollowUpDeps = {}): Promise<number> {
  const now = deps.now ?? new Date();
  const database = deps.db ?? getDb();
  let sent = 0;
  for (const c of await findFollowUpCandidates(now, deps.systemDb)) {
    const local = localTime(c.timezone, now);
    // Nobody wants a sales message at night; a later run picks it up in the morning if still due
    if (local.time < DAYTIME.from || local.time >= DAYTIME.until) continue;
    const ctx = { organizationId: c.organization_id, locationScope: "all" as const };
    const locale = c.locale === "en" ? "en" : "tr";

    const prepared = await withTenant(
      ctx,
      async (db) => {
        // Re-check under the tenant lock: a person may have taken over or the customer booked meanwhile
        const [conversation] = await db.select(conversations, eq(conversations.id, c.id));
        const booked = await db.select(appointments, eq(appointments.conversationId, c.id));
        if (
          !conversation ||
          conversation.followUpSentAt ||
          conversation.handledBy !== "ai" ||
          booked.length
        ) {
          return null;
        }
        await db.update(
          conversations,
          { followUpSentAt: now, lastMessageAt: now },
          eq(conversations.id, c.id),
        );
        let target: WhatsAppTarget | null;
        try {
          target = await whatsappTarget(db, c.id);
          if (target) assertWindowOpen(target, now);
        } catch (e) {
          if (e instanceof DeliveryError) return null;
          throw e;
        }
        const text = c.booking_url ? FOLLOW_UP_WITH_LINK[locale](c.booking_url) : FOLLOW_UP_TEXT[locale];
        const [message] = await db.insert(messages, {
          conversationId: c.id,
          role: "assistant",
          content: text,
          channel: conversation.channel,
          status: target ? "queued" : "sent",
          handledBy: "ai",
          intent: "follow_up",
          createdAt: now,
        });
        await recordEvent(
          db,
          {
            type: "follow_up_sent",
            locationId: c.location_id,
            conversationId: c.id,
            contactId: c.contact_id,
          },
          now,
        );
        return message ? { messageId: message.id, text, target } : null;
      },
      database,
    );
    if (!prepared) continue;
    sent++;
    if (!prepared.target) continue;
    try {
      const delivered = await (deps.send ?? sendWhatsAppText)(prepared.target.credentials, {
        to: prepared.target.to,
        text: prepared.text,
      });
      await withTenant(ctx, (db) => markSent(db, prepared.messageId, delivered.messageId), database);
    } catch {
      // A reminder is not worth retrying: mark it and move on
      await withTenant(ctx, (db) => markFailed(db, prepared.messageId), database);
    }
  }
  return sent;
}

export const FOLLOW_UP_QUEUE = "follow-ups";
const FOLLOW_UP_EVERY_MS = 15 * 60 * 1000;

/** Registers the repeating check once; calling it again on every worker start is safe. */
export async function scheduleFollowUps(): Promise<Queue> {
  const queue = new Queue(FOLLOW_UP_QUEUE, { connection: redisConnection() });
  await queue.upsertJobScheduler(
    "follow-ups-every-15-minutes",
    { every: FOLLOW_UP_EVERY_MS },
    { name: "send-due", opts: { removeOnComplete: 100, removeOnFail: 100 } },
  );
  return queue;
}
