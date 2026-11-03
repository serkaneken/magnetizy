// Worker entrypoint: registers queue consumers and shuts them down cleanly.
import { getEmbeddingProvider, getReplyModel } from "@ai-asistan/ai";
import {
  ingestJobSchema,
  ingestKnowledgeSource,
  KNOWLEDGE_QUEUE,
  redisConnection,
} from "@ai-asistan/engines/knowledge";
import {
  FOLLOW_UP_QUEUE,
  processWhatsAppWebhook,
  scheduleFollowUps,
  sendDueFollowUps,
  WHATSAPP_QUEUE,
} from "@ai-asistan/engines/messaging";
import {
  scheduleWeeklySummaries,
  sendDueWeeklySummaries,
  WEEKLY_SUMMARY_QUEUE,
} from "@ai-asistan/engines/metrics";
import { Worker } from "bullmq";

const embedder = getEmbeddingProvider();

const knowledgeWorker = new Worker(
  KNOWLEDGE_QUEUE,
  async (job) => {
    const { organizationId, sourceId } = ingestJobSchema.parse(job.data);
    // The job was enqueued by our server for this organization; the source row itself is read under RLS
    const result = await ingestKnowledgeSource({ organizationId, locationScope: "all" }, sourceId, {
      embedder,
    });
    console.info(`[worker] knowledge ${sourceId}: ${result.status}`, "error" in result ? result.error : "");
    return result;
  },
  { connection: redisConnection(), concurrency: 4 },
);

knowledgeWorker.on("failed", (job, err) => {
  console.error(`[worker] knowledge job ${job?.id} failed`, err);
});

// Customer messages: one conversation's messages must not race, and replies are model-bound
const whatsappWorker = new Worker(
  WHATSAPP_QUEUE,
  (job) => processWhatsAppWebhook(job.data, { model: getReplyModel(), embedder }),
  { connection: redisConnection(), concurrency: 1 },
);

whatsappWorker.on("failed", (job, err) => {
  console.error(`[worker] whatsapp job ${job?.id} failed`, err);
});

// Same-day reminders to customers who asked a price and did not book
const followUpQueue = await scheduleFollowUps();
const followUpWorker = new Worker(
  FOLLOW_UP_QUEUE,
  async () => {
    const sent = await sendDueFollowUps();
    if (sent) console.info(`[worker] follow-ups sent: ${sent}`);
    return sent;
  },
  { connection: redisConnection(), concurrency: 1 },
);

followUpWorker.on("failed", (job, err) => {
  console.error(`[worker] follow-up job ${job?.id} failed`, err);
});

// The owner's Monday summary, at 09:00 in each business's own timezone
const weeklyQueue = await scheduleWeeklySummaries();
const weeklyWorker = new Worker(
  WEEKLY_SUMMARY_QUEUE,
  async () => {
    const sent = await sendDueWeeklySummaries();
    if (sent) console.info(`[worker] weekly summaries sent: ${sent}`);
    return sent;
  },
  { connection: redisConnection(), concurrency: 1 },
);

weeklyWorker.on("failed", (job, err) => {
  console.error(`[worker] weekly summary job ${job?.id} failed`, err);
});

console.info(
  `[worker] started (queues: ${KNOWLEDGE_QUEUE}, ${WHATSAPP_QUEUE}, ${FOLLOW_UP_QUEUE}, ${WEEKLY_SUMMARY_QUEUE}, embeddings: ${embedder.model})`,
);

async function shutdown(signal: string): Promise<void> {
  console.info(`[worker] ${signal} received, finishing running jobs`);
  await Promise.all([
    knowledgeWorker.close(),
    whatsappWorker.close(),
    followUpWorker.close(),
    followUpQueue.close(),
    weeklyWorker.close(),
    weeklyQueue.close(),
  ]);
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
