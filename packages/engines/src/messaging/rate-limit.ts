import type { Redis } from "ioredis";

export interface RateLimit {
  key: string;
  limit: number;
  windowSeconds: number;
}

/**
 * Public channels cost money per message (model calls), so every visitor, IP and business
 * gets a ceiling. Fixed windows in Redis: cheap, and good enough against abuse.
 * Returns the first limit that is exceeded, or null.
 */
export async function checkRateLimits(redis: Redis, limits: RateLimit[]): Promise<RateLimit | null> {
  for (const l of limits) {
    const key = `ratelimit:${l.key}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, l.windowSeconds);
    if (count > l.limit) return l;
  }
  return null;
}

export function webchatLimits(input: {
  connectionId: string;
  visitorId: string;
  ip: string | null;
}): RateLimit[] {
  return [
    { key: `webchat:visitor:${input.visitorId}`, limit: 20, windowSeconds: 10 * 60 },
    ...(input.ip ? [{ key: `webchat:ip:${input.ip}`, limit: 60, windowSeconds: 60 * 60 }] : []),
    // Caps one business's model spend even if many visitors (or bots) write at once
    { key: `webchat:connection:${input.connectionId}`, limit: 300, windowSeconds: 60 * 60 },
  ];
}

/** The booking form calls no model, but every request rings the owner's phone: keep it human-paced. */
export function bookingFormLimits(input: { visitorId: string; ip: string | null }): RateLimit[] {
  return [
    { key: `booking-form:visitor:${input.visitorId}`, limit: 5, windowSeconds: 10 * 60 },
    ...(input.ip ? [{ key: `booking-form:ip:${input.ip}`, limit: 20, windowSeconds: 60 * 60 }] : []),
  ];
}
