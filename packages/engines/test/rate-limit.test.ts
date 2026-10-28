import { describe, expect, it } from "vitest";
import { checkRateLimits, webchatLimits } from "../src/messaging";

/** Minimal in-memory stand-in for the two Redis commands the limiter uses. */
function fakeRedis() {
  const counts = new Map<string, number>();
  return {
    incr: async (k: string) => {
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return counts.get(k)!;
    },
    expire: async () => 1,
  };
}

describe("webchat rate limits", () => {
  it("stops a visitor after 20 messages but not other visitors", async () => {
    const redis = fakeRedis() as never;
    const limits = (visitorId: string) => webchatLimits({ connectionId: "c", visitorId, ip: null });
    for (let i = 0; i < 20; i++) expect(await checkRateLimits(redis, limits("v1"))).toBeNull();
    expect(await checkRateLimits(redis, limits("v1"))).toMatchObject({ limit: 20 });
    expect(await checkRateLimits(redis, limits("v2"))).toBeNull();
  });
});
