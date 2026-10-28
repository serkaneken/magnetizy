// Worker entrypoint: registers queue consumers and shuts them down cleanly.
import { getEmbeddingProvider } from "@ai-asistan/ai";
import {
  ingestJobSchema,
  ingestKnowledgeSource,
  KNOWLEDGE_QUEUE,
  redisConnection,
} from "@ai-asistan/engines/knowledge";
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

console.info(`[worker] started (queues: ${KNOWLEDGE_QUEUE}, embeddings: ${embedder.model})`);

async function shutdown(signal: string): Promise<void> {
  console.info(`[worker] ${signal} received, finishing running jobs`);
  await knowledgeWorker.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
