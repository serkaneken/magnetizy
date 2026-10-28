import { Queue, type ConnectionOptions } from "bullmq";
import { z } from "zod";

export const KNOWLEDGE_QUEUE = "knowledge-ingest";

/** Job payloads are written by our own server code, never by users; still validated on both ends. */
export const ingestJobSchema = z.object({ organizationId: z.uuid(), sourceId: z.uuid() });
export type IngestJob = z.infer<typeof ingestJobSchema>;

export function redisConnection(): ConnectionOptions {
  // BullMQ workers need maxRetriesPerRequest: null to block on Redis without timing out
  return { url: process.env.REDIS_URL ?? "redis://localhost:6379", maxRetriesPerRequest: null };
}

let queue: Queue | undefined;

function knowledgeQueue(): Queue {
  queue ??= new Queue(KNOWLEDGE_QUEUE, { connection: redisConnection() });
  return queue;
}

/** Call after the transaction that created the source has committed, so the worker can see it. */
export async function enqueueIngest(job: IngestJob): Promise<void> {
  await knowledgeQueue().add("ingest", ingestJobSchema.parse(job), {
    attempts: 3,
    backoff: { type: "exponential", delay: 5_000 },
    removeOnComplete: 1000,
    removeOnFail: 1000,
  });
}
