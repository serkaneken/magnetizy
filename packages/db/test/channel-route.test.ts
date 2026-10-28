import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resolveChannelRoute, tenantForRoute } from "../src/channel-route";
import { channelConnections, locations } from "../src/schema";
import { withTenant } from "../src/tenant";
import { appDb, closeAll, createOrg, resetTenants, type OrgFixture } from "./db";

describe("channel routing for inbound messages", () => {
  let a: OrgFixture;
  let b: OrgFixture;

  beforeEach(async () => {
    await resetTenants();
    a = await createOrg("org-a");
    b = await createOrg("org-b");
    for (const [org, key] of [
      [a, "key-a-0123456789abcdef"],
      [b, "key-b-0123456789abcdef"],
    ] as const) {
      await withTenant(
        { organizationId: org.id, locationScope: "all" },
        (db) =>
          db.insert(channelConnections, {
            locationId: org.mainLocationId,
            channel: "webchat",
            externalId: key,
          }),
        appDb,
      );
    }
  });

  afterAll(closeAll);

  it("finds the organization and location for an exact key", async () => {
    const route = await resolveChannelRoute("webchat", "key-a-0123456789abcdef", appDb);
    expect(route).toMatchObject({ organizationId: a.id, locationId: a.mainLocationId });
    expect(tenantForRoute(route!)).toEqual({ organizationId: a.id, locationScope: [a.mainLocationId] });
  });

  it("finds nothing for a wrong key or a different channel", async () => {
    expect(await resolveChannelRoute("webchat", "key-a", appDb)).toBeNull();
    expect(await resolveChannelRoute("whatsapp", "key-a-0123456789abcdef", appDb)).toBeNull();
  });

  it("does not open any other row or table", async () => {
    const leaked = await appDb.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.channel_lookup', 'webchat:key-a-0123456789abcdef', true)`);
      const connections = await tx.select().from(channelConnections);
      const locs = await tx.select().from(locations);
      return { connections: connections.length, locations: locs.length };
    });
    expect(leaked).toEqual({ connections: 1, locations: 0 });
  });

  it("cannot be used to write", async () => {
    await expect(
      appDb.transaction(async (tx) => {
        await tx.execute(
          sql`select set_config('app.channel_lookup', 'webchat:key-a-0123456789abcdef', true)`,
        );
        await tx.update(channelConnections).set({ displayName: "hacked" });
        const [row] = await tx.select().from(channelConnections);
        return row?.displayName;
      }),
    ).resolves.not.toBe("hacked");
  });
});
