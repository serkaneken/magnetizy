import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Anything queries can run on: the pool-backed database or an open transaction. */
export type Queryable = Database | Transaction;

export function createDb(connectionString: string): { db: Database; pool: Pool } {
  const pool = new Pool({ connectionString });
  return { db: drizzle(pool, { schema, casing: "snake_case" }), pool };
}

const singletons = new Map<string, Database>();

function lazyDb(envName: string): Database {
  let db = singletons.get(envName);
  if (!db) {
    const url = process.env[envName];
    if (!url) throw new Error(`${envName} is not set`);
    db = createDb(url).db;
    singletons.set(envName, db);
  }
  return db;
}

/**
 * Application connection (role app_user, subject to RLS). Tenant tables return nothing
 * here unless the query runs inside withTenant(); use it directly only for auth and
 * global read-only catalogs.
 */
export function getDb(): Database {
  return lazyDb("DATABASE_URL");
}

/** BYPASSRLS connection. Only reachable through withSystemAccess(). */
export function getSystemDb(): Database {
  return lazyDb("DATABASE_URL_SYSTEM");
}
