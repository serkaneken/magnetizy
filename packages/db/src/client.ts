import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

export function createDb(connectionString: string): { db: Database; pool: Pool } {
  const pool = new Pool({ connectionString });
  return { db: drizzle(pool, { schema, casing: "snake_case" }), pool };
}

let singleton: Database | undefined;

/**
 * Process-wide raw database handle. Tenant data must be accessed through scopedDb();
 * use this directly only for global tables (sector templates, prospects, auth).
 */
export function getDb(): Database {
  if (!singleton) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    singleton = createDb(url).db;
  }
  return singleton;
}
