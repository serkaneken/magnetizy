import {
  sendWhatsAppText,
  WhatsAppSendError,
  type InboundMessage,
  type StatusUpdate,
} from "@ai-asistan/channels";
import { getDb, resolveChannelRoute, tenantForRoute, withTenant } from "@ai-asistan/db";
import { Queue } from "bullmq";
import { z } from "zod";
import { redisConnection } from "../knowledge/queue";
import { applyStatusUpdate, markFailed, markSent, whatsappTarget } from "./delivery";
import { handleInbound } from "./inbound";
import type { ReplyDeps } from "./reply";

/**
 * Webhooks are acknowledged right away and processed here: Meta retries slow webhooks, and
 * the model call can take seconds. Each message is processed once (handleInbound dedupes).
 */
export const WHATSAPP_QUEUE = "whatsapp-webhooks";

const jobSchema = z.object({
  messages: z.array(
    z.object({
      phoneNumberId: z.string(),
      messageId: z.string(),
      from: z.string(),
      fromName: z.string().nullable(),
      kind: z.enum(["text", "unsupported"]),
      text: z.string(),
      sentAt: z.coerce.date(),
    }),
  ),
  statuses: z.array(
    z.object({
      phoneNumberId: z.string(),
      messageId: z.string(),
      status: z.enum(["sent", "delivered", "read", "failed"]),
    }),
  ),
});
export type WhatsAppJob = z.infer<typeof jobSchema>;

let queue: Queue | undefined;

export async function enqueueWhatsAppWebhook(job: { messages: InboundMessage[]; statuses: StatusUpdate[] }) {
  if (!job.messages.length && !job.statuses.length) return;
  queue ??= new Queue(WHATSAPP_QUEUE, { connection: redisConnection() });
  await queue.add("webhook", job, {
    attempts: 5,
    backoff: { type: "exponential", delay: 3_000 },
    removeOnComplete: 1000,
    removeOnFail: 1000,
  });
}

export interface WhatsAppProcessDeps extends ReplyDeps {
  send?: typeof sendWhatsAppText;
}

export async function processWhatsAppWebhook(raw: unknown, deps: WhatsAppProcessDeps): Promise<void> {
  const job = jobSchema.parse(raw);
  const database = deps.db ?? getDb();
  const send = deps.send ?? sendWhatsAppText;

  for (const message of job.messages) {
    const route = await resolveChannelRoute("whatsapp", message.phoneNumberId, database);
    // A number nobody connected (or disconnected): nothing to answer for
    if (!route || route.status !== "active") continue;
    const result = await handleInbound(
      route,
      {
        channel: "whatsapp",
        contact: { kind: "phone", phone: message.from, name: message.fromName },
        message: message.text,
        kind: message.kind,
        externalMessageId: message.messageId,
      },
      deps,
    );
    const reply = result.reply;
    if (!reply) continue;

    // Deliver outside any transaction, then record the outcome
    const ctx = tenantForRoute(route);
    const target = await withTenant(ctx, (db) => whatsappTarget(db, result.conversationId), database);
    if (!target) continue;
    try {
      const sent = await send(target.credentials, { to: target.to, text: reply.text });
      await withTenant(ctx, (db) => markSent(db, reply.messageId, sent.messageId), database);
    } catch (e) {
      await withTenant(ctx, (db) => markFailed(db, reply.messageId), database);
      // Only an unreachable API is worth retrying; a rejected message would fail again
      if (e instanceof WhatsAppSendError && e.code === "unavailable") throw e;
    }
  }

  for (const status of job.statuses) {
    const route = await resolveChannelRoute("whatsapp", status.phoneNumberId, database);
    if (!route) continue;
    await withTenant(tenantForRoute(route), (db) => applyStatusUpdate(db, status), database);
  }
}
