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

/**
 * Test-only: an appointment request as the assistant would have collected it in web chat,
 * for the business the user belongs to. Runs as the local superuser, which RLS does not apply to.
 */
export async function seedAppointmentRequest(
  email: string,
  service: { name: string; priceMinor: number },
  daysFromNow = 2,
) {
  const client = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ organization_id: string; location_id: string }>(
      `select m.organization_id, l.id as location_id from memberships m
         join users u on u.id = m.user_id
         join locations l on l.organization_id = m.organization_id
       where u.email = $1 order by l.created_at limit 1`,
      [email],
    );
    const target = rows[0];
    if (!target) throw new Error(`no business for ${email}`);
    const org = target.organization_id;
    const { rows: contact } = await client.query<{ id: string }>(
      "insert into contacts (organization_id, display_name, webchat_visitor_id) values ($1, 'Can', $2) returning id",
      [org, `e2e-visitor-${Date.now()}`],
    );
    const { rows: conversation } = await client.query<{ id: string }>(
      `insert into conversations (organization_id, location_id, contact_id, channel, last_inbound_at, last_message_at)
       values ($1, $2, $3, 'webchat', now(), now()) returning id`,
      [org, target.location_id, contact[0]!.id],
    );
    const startsAt = new Date(Date.now() + daysFromNow * 86_400_000);
    await client.query(
      `insert into appointments (organization_id, location_id, contact_id, conversation_id, source_channel,
         starts_at, ends_at, status, is_after_hours, estimated_value_minor, customer_name, service_summary)
       values ($1, $2, $3, $4, 'webchat', $5, $6, 'pending', true, $7, 'Can', $8)`,
      [
        org,
        target.location_id,
        contact[0]!.id,
        conversation[0]!.id,
        startsAt,
        new Date(startsAt.getTime() + 3_600_000),
        service.priceMinor,
        service.name,
      ],
    );
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    await client.end();
  }
}

/** Test-only: links the user's business to a Google listing, as choosing it in settings would. */
export async function setGooglePlaceId(email: string, placeId: string): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    await client.query(
      `update business_profiles set google_place_id = $2 where organization_id in
         (select m.organization_id from memberships m join users u on u.id = m.user_id where u.email = $1)`,
      [email, placeId],
    );
  } finally {
    await client.end();
  }
}

/**
 * Test-only: a customer question the assistant handed over because the business data had no
 * answer, stored the way the reply pipeline stores it.
 */
export async function seedKnowledgeGap(email: string, question: string): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ organization_id: string; location_id: string }>(
      `select m.organization_id, l.id as location_id from memberships m
         join users u on u.id = m.user_id
         join locations l on l.organization_id = m.organization_id
       where u.email = $1 order by l.created_at limit 1`,
      [email],
    );
    const target = rows[0];
    if (!target) throw new Error(`no business for ${email}`);
    const org = target.organization_id;
    const { rows: contact } = await client.query<{ id: string }>(
      "insert into contacts (organization_id, webchat_visitor_id) values ($1, $2) returning id",
      [org, `e2e-gap-${Date.now()}`],
    );
    const { rows: conversation } = await client.query<{ id: string }>(
      `insert into conversations (organization_id, location_id, contact_id, channel, status, handled_by)
       values ($1, $2, $3, 'webchat', 'pending_human', 'human') returning id`,
      [org, target.location_id, contact[0]!.id],
    );
    const decision = { action: "handoff", reason: "model_requested", detail: "no data", sources: [] };
    await client.query(
      `insert into messages (organization_id, conversation_id, role, content, channel, status, created_at)
       values ($1, $2, 'customer', $3, 'webchat', 'received', now() - interval '1 second')`,
      [org, conversation[0]!.id, question],
    );
    await client.query(
      `insert into messages (organization_id, conversation_id, role, content, channel, status, handled_by, intent, tool_calls)
       values ($1, $2, 'assistant', 'Bunu işletmeye soruyorum.', 'webchat', 'sent', 'ai', 'other', $3::jsonb)`,
      [org, conversation[0]!.id, JSON.stringify([{ name: "reply_decision", input: decision }])],
    );
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    await client.end();
  }
}

/** Test-only: how many devices the user registered for push notifications. */
export async function countPushDevices(email: string): Promise<number> {
  const client = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ n: string }>(
      "select count(*) as n from push_subscriptions p join users u on u.id = p.user_id where u.email = $1",
      [email],
    );
    return Number(rows[0]?.n ?? 0);
  } finally {
    await client.end();
  }
}

/** Test-only: moves a customer's appointment to yesterday, as if its time had passed. */
export async function moveAppointmentToPast(email: string, customerName: string): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    await client.query(
      `update appointments set starts_at = now() - interval '1 day', ends_at = now() - interval '23 hours'
       where customer_name = $2 and organization_id in
         (select m.organization_id from memberships m join users u on u.id = m.user_id where u.email = $1)`,
      [email, customerName],
    );
  } finally {
    await client.end();
  }
}
