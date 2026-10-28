import { eq, sql } from "drizzle-orm";
import { getDb, type Database } from "./client";
import { channelConnections } from "./schema";
import type { TenantContext } from "./tenant";

export type RoutedChannel = (typeof channelConnections.$inferSelect)["channel"];

export interface ChannelRoute {
  connectionId: string;
  organizationId: string;
  locationId: string;
  status: (typeof channelConnections.$inferSelect)["status"];
}

/**
 * Maps an inbound (channel, externalId) to its organization and location before any tenant
 * context exists. Uses the channel_route_lookup policy, which exposes only the one matching
 * connection row (see migrations/0007_channel_route_lookup.sql).
 */
export async function resolveChannelRoute(
  channel: RoutedChannel,
  externalId: string,
  db: Database = getDb(),
): Promise<ChannelRoute | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.channel_lookup', ${`${channel}:${externalId}`}, true)`);
    const [row] = await tx
      .select({
        connectionId: channelConnections.id,
        organizationId: channelConnections.organizationId,
        locationId: channelConnections.locationId,
        status: channelConnections.status,
      })
      .from(channelConnections)
      .where(eq(channelConnections.externalId, externalId));
    return row ?? null;
  });
}

/**
 * Tenant context for handling an inbound message on a routed channel. Derived from the
 * database lookup above, never from the request, and limited to the connection's location.
 */
export function tenantForRoute(route: ChannelRoute): TenantContext {
  return { organizationId: route.organizationId, locationScope: [route.locationId] };
}
