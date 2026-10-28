import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getSystemDb, type Database, type Transaction } from "./client";
import { auditLogs } from "./schema";
import { scopedDb, type ScopedDb } from "./scoped";

/** Which locations of the organization the caller may see. */
export type LocationScope = "all" | string[];

export interface TenantContext {
  organizationId: string;
  locationScope: LocationScope;
}

const uuid = z.uuid();

function encodeScope(scope: LocationScope): string {
  if (scope === "all") return "all";
  // An empty list must stay distinguishable from "unset"; it simply matches no location
  return scope.map((id) => uuid.parse(id)).join(",");
}

/** Roles that see every location; everyone else is limited to memberships.location_ids. */
export const ALL_LOCATION_ROLES = new Set(["owner", "admin"]);

export function locationScopeFor(role: string, locationIds: string[]): LocationScope {
  return role.split(",").some((r) => ALL_LOCATION_ROLES.has(r.trim())) ? "all" : locationIds;
}

/**
 * Runs fn in a transaction with the tenant set via transaction-local settings, so RLS
 * applies to every statement and nothing leaks to the next user of the pooled connection.
 *
 * Keep it short: never await LLM or HTTP calls inside - read, close, call, then write
 * in a new withTenant().
 */
export async function withTenant<T>(
  ctx: TenantContext,
  fn: (db: ScopedDb, tx: Transaction) => Promise<T>,
  db: Database = getDb(),
): Promise<T> {
  const organizationId = uuid.parse(ctx.organizationId);
  const scope = encodeScope(ctx.locationScope);
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.current_org_id', ${organizationId}, true), set_config('app.location_scope', ${scope}, true)`,
    );
    return fn(scopedDb(tx, organizationId), tx);
  });
}

export interface SystemAccessOptions {
  actorUserId?: string;
  organizationId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Tenant-independent access (admin panel, founder command center, worker batch jobs).
 * Bypasses RLS through a separate role; every call is written to audit_logs in the
 * same transaction, so an access without an audit row cannot happen.
 */
export async function withSystemAccess<T>(
  reason: string,
  fn: (tx: Transaction) => Promise<T>,
  options: SystemAccessOptions = {},
  db: Database = getSystemDb(),
): Promise<T> {
  if (!reason.trim()) throw new Error("withSystemAccess requires a reason");
  return db.transaction(async (tx) => {
    await tx.insert(auditLogs).values({
      organizationId: options.organizationId ?? null,
      actorType: options.actorUserId ? "user" : "system",
      actorUserId: options.actorUserId ?? null,
      action: "system_access",
      metadata: { reason, ...options.metadata },
    });
    return fn(tx);
  });
}
