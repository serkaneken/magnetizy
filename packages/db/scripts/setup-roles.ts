/**
 * Creates the three database roles and hands table ownership to app_owner.
 * Idempotent; run as a superuser (local dev / CI). In Neon, run the same statements
 * once from the console with production passwords - see docs/ARCHITECTURE.md.
 *
 * Role names and passwords are taken from DATABASE_URL, DATABASE_URL_SYSTEM and
 * DATABASE_URL_MIGRATE so there is a single source of truth.
 */
import { Client } from "pg";

interface RoleSpec {
  name: string;
  password: string;
  bypassRls: boolean;
}

function roleFromUrl(envName: string, bypassRls: boolean): RoleSpec {
  const value = process.env[envName];
  if (!value) throw new Error(`${envName} is not set`);
  const url = new URL(value);
  return { name: decodeURIComponent(url.username), password: decodeURIComponent(url.password), bypassRls };
}

export function rolesFromEnv(): { owner: RoleSpec; app: RoleSpec; system: RoleSpec } {
  return {
    owner: roleFromUrl("DATABASE_URL_MIGRATE", false),
    app: roleFromUrl("DATABASE_URL", false),
    system: roleFromUrl("DATABASE_URL_SYSTEM", true),
  };
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;

export async function setupRoles(adminUrl: string, databases: string[]): Promise<void> {
  const { owner, app, system } = rolesFromEnv();
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    for (const role of [owner, app, system]) {
      const attrs = `LOGIN PASSWORD ${literal(role.password)} ${role.bypassRls ? "BYPASSRLS" : "NOBYPASSRLS"} NOSUPERUSER NOCREATEDB NOCREATEROLE`;
      const exists = await admin.query("select 1 from pg_roles where rolname = $1", [role.name]);
      await admin.query(`${exists.rowCount ? "ALTER" : "CREATE"} ROLE ${ident(role.name)} WITH ${attrs}`);
    }
  } finally {
    await admin.end();
  }

  for (const database of databases) {
    const dbUrl = new URL(adminUrl);
    dbUrl.pathname = `/${database}`;
    const client = new Client({ connectionString: dbUrl.toString() });
    await client.connect();
    try {
      // Database owner => owner of the public schema (pg_database_owner) and allowed to create in it
      await client.query(`ALTER DATABASE ${ident(database)} OWNER TO ${ident(owner.name)}`);
      for (const role of [app, system]) {
        await client.query(`GRANT CONNECT ON DATABASE ${ident(database)} TO ${ident(role.name)}`);
      }
      // Hand over objects created before the roles existed (e.g. by an earlier superuser migration)
      await client.query(`
        DO $$
        DECLARE r record;
        BEGIN
          FOR r IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('public', 'drizzle') LOOP
            EXECUTE format('ALTER TABLE %I.%I OWNER TO ${owner.name}', r.schemaname, r.tablename);
          END LOOP;
          FOR r IN SELECT sequence_schema AS s, sequence_name AS n FROM information_schema.sequences
                   WHERE sequence_schema IN ('public', 'drizzle') LOOP
            EXECUTE format('ALTER SEQUENCE %I.%I OWNER TO ${owner.name}', r.s, r.n);
          END LOOP;
          FOR r IN SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                   WHERE n.nspname = 'public' AND t.typtype = 'e' LOOP
            EXECUTE format('ALTER TYPE public.%I OWNER TO ${owner.name}', r.typname);
          END LOOP;
          IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle') THEN
            ALTER SCHEMA drizzle OWNER TO ${owner.name};
          END IF;
        END $$;
      `);
      // pgvector needs a superuser to install; create it here so migrations don't have to
      await client.query("CREATE EXTENSION IF NOT EXISTS vector");
    } finally {
      await client.end();
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  if (!adminUrl) throw new Error("DATABASE_ADMIN_URL is not set");
  const main = new URL(process.env.DATABASE_URL ?? "").pathname.slice(1);
  const test = process.env.TEST_DATABASE_NAME;
  await setupRoles(adminUrl, test ? [main, test] : [main]);
  console.info(`Roles ready for: ${[main, test].filter(Boolean).join(", ")}`);
}
