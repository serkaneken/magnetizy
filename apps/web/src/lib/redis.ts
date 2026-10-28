import "server-only";
import { Redis } from "ioredis";

let client: Redis | undefined;

/** Shared Redis connection for rate limits. */
export function getRedis(): Redis {
  client ??= new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 2 });
  return client;
}
