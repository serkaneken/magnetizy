import { and, eq, getTableColumns, getTableName, is, type InferInsertModel, type SQL } from "drizzle-orm";
import { PgTable, type PgColumn, type PgUpdateSetSource } from "drizzle-orm/pg-core";
import type { Queryable } from "./client";
import * as schema from "./schema";

/** A table that belongs to a single organization. */
export type TenantTable = PgTable & { organizationId: PgColumn };

type TenantInsert<T extends TenantTable> = Omit<InferInsertModel<T>, "organizationId">;
type TenantUpdate<T extends TenantTable> = Omit<PgUpdateSetSource<T>, "organizationId">;

/**
 * Tenant-scoped data access - the first lock. Every read, update and delete is filtered
 * by organizationId and every insert gets it stamped. RLS is the second lock; obtain a
 * ScopedDb through withTenant(), which sets the RLS context on the same transaction.
 */
export function scopedDb(db: Queryable, organizationId: string) {
  if (!organizationId) throw new Error("scopedDb requires an organizationId");

  const scope = (table: TenantTable, where?: SQL): SQL => {
    const tenant = eq(table.organizationId, organizationId);
    return where ? (and(tenant, where) as SQL) : tenant;
  };

  return {
    organizationId,

    select<T extends TenantTable>(table: T, where?: SQL) {
      return db
        .select()
        .from(table as PgTable)
        .where(scope(table, where)) as unknown as Promise<T["$inferSelect"][]>;
    },

    async insert<T extends TenantTable>(table: T, values: TenantInsert<T> | TenantInsert<T>[]) {
      const rows = (Array.isArray(values) ? values : [values]).map((v) => ({ ...v, organizationId }));
      return (await db
        .insert(table)
        .values(rows as InferInsertModel<T>[])
        .returning()) as T["$inferSelect"][];
    },

    async update<T extends TenantTable>(table: T, set: TenantUpdate<T>, where?: SQL) {
      // Guard against runtime callers smuggling organizationId past the type
      const { organizationId: _ignored, ...safe } = set as Record<string, unknown>;
      return (await db
        .update(table)
        .set(safe as PgUpdateSetSource<T>)
        .where(scope(table, where))
        .returning()) as T["$inferSelect"][];
    },

    async delete<T extends TenantTable>(table: T, where?: SQL) {
      return (await db.delete(table).where(scope(table, where)).returning()) as T["$inferSelect"][];
    },
  };
}

export type ScopedDb = ReturnType<typeof scopedDb>;

/**
 * Tables intentionally without a required organizationId: global catalogs, auth,
 * the founder's sales pipeline, and audit logs (which must outlive a tenant).
 */
export const GLOBAL_TABLES = new Set([
  "users",
  // User-level, written only through withSystemAccess; app_user has no access (migration 0017)
  "password_resets",
  "sessions",
  "accounts",
  "verifications",
  "organizations",
  "sector_groups",
  "sector_templates",
  "plans",
  "prospects",
  "audit_logs",
]);

/**
 * Tenant tables deliberately left outside RLS: Better Auth reads them without a tenant
 * context (e.g. listing every organization a user belongs to). Access goes through
 * Better Auth only.
 */
export const RLS_EXEMPT_TABLES = new Set(["memberships", "invitations"]);

export function listTables(): { name: string; table: PgTable }[] {
  return Object.values(schema as Record<string, unknown>)
    .filter((v): v is PgTable => is(v, PgTable))
    .map((table) => ({ name: getTableName(table), table }));
}

export function hasTenantColumn(table: PgTable): boolean {
  const col = getTableColumns(table).organizationId;
  return col !== undefined && col.notNull;
}
