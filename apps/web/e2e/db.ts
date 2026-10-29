import { existsSync } from "node:fs";
import { Client } from "pg";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** Test-only: grants the platform founder role, which the app only assigns at sign-up from FOUNDER_EMAILS. */
export async function makeFounder(email: string): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("update users set role = 'founder' where email = $1", [email]);
  } finally {
    await client.end();
  }
}

/**
 * Test-only: moves the user to a new organization and deletes the one their session points at,
 * as happens when a business is removed. Runs as the local superuser because the delete
 * cascades into tenant tables under RLS.
 */
export async function replaceUsersOrganization(email: string, newName: string): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ user_id: string; organization_id: string }>(
      "select m.user_id, m.organization_id from memberships m join users u on u.id = m.user_id where u.email = $1",
      [email],
    );
    const userId = rows[0]?.user_id;
    if (!userId) throw new Error(`no membership for ${email}`);
    const slug = `e2e-${Date.now()}`;
    const { rows: created } = await client.query<{ id: string }>(
      "insert into organizations (name, slug) values ($1, $2) returning id",
      [newName, slug],
    );
    await client.query("insert into memberships (organization_id, user_id, role) values ($1, $2, 'owner')", [
      created[0]!.id,
      userId,
    ]);
    await client.query("delete from organizations where id = any($1::uuid[])", [
      rows.map((r) => r.organization_id),
    ]);
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    await client.end();
  }
}

const TEST_EMAILS = ["e2e+%@example.com", "shot+%@example.com"];
const TEST_PROSPECTS = ["Test Kuaför %", "Silinecek %"];

/**
 * Removes what test runs created in the dev database: test users, the organizations only they
 * belong to, test prospects and their demos. Real data is matched by none of these patterns.
 */
export async function cleanupTestData(): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    await client.query("begin");
    const testUsers = "select id from users where email like any($1::text[])";
    await client.query(
      `delete from organizations o where exists (select 1 from memberships m where m.organization_id = o.id and m.user_id in (${testUsers}))
         and not exists (select 1 from memberships m where m.organization_id = o.id and m.user_id not in (${testUsers}))`,
      [TEST_EMAILS],
    );
    await client.query(
      `delete from organizations where is_demo and id in
         (select demo_organization_id from prospects where source = 'manual' and business_name like any($1::text[]))`,
      [TEST_PROSPECTS],
    );
    await client.query(
      "delete from prospects where source = 'manual' and business_name like any($1::text[])",
      [TEST_PROSPECTS],
    );
    await client.query(`delete from users where id in (${testUsers})`, [TEST_EMAILS]);
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    await client.end();
  }
}
