import { sql } from "drizzle-orm";
import { createDb, type Database } from "../src/client";
import { organizations } from "../src/schema";
import { withTenant } from "../src/tenant";
import { locations } from "../src/schema";
import { TEST_URLS } from "./env";
import type { Pool } from "pg";

const handles: Pool[] = [];
function open(url: string, max?: number): Database {
  const { db, pool } = createDb(url);
  if (max) pool.options.max = max;
  handles.push(pool);
  return db;
}

/** app_user: what the web app and worker use. */
export const appDb = open(TEST_URLS.app);
/** app_system: BYPASSRLS. */
export const systemDb = open(TEST_URLS.system);
/** app_owner: migrations, fixtures for global tables, truncation. */
export const ownerDb = open(TEST_URLS.owner);

export function openAppDb(max: number): Database {
  return open(TEST_URLS.app, max);
}

export async function closeAll(): Promise<void> {
  await Promise.all(handles.map((p) => p.end()));
}

export async function resetTenants(): Promise<void> {
  await ownerDb.execute(sql`truncate table organizations, audit_logs cascade`);
}

export interface OrgFixture {
  id: string;
  mainLocationId: string;
}

/** Creates an organization with its default location, the way the app does. */
export async function createOrg(slug: string): Promise<OrgFixture> {
  const [org] = await appDb.insert(organizations).values({ name: slug, slug }).returning();
  const [location] = await withTenant(
    { organizationId: org!.id, locationScope: "all" },
    (db) => db.insert(locations, { name: "Ana şube" }),
    appDb,
  );
  return { id: org!.id, mainLocationId: location!.id };
}
