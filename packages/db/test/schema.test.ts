import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { GLOBAL_TABLES, hasTenantColumn, listTables, RLS_EXEMPT_TABLES } from "../src/scoped";
import { appDb, closeAll, ownerDb } from "./db";

describe("schema tenancy", () => {
  const tables = listTables();

  afterAll(closeAll);

  it("defines every table from the data model", () => {
    expect(tables.length).toBe(31);
  });

  it("requires a non-null organizationId on every tenant table", () => {
    const missing = tables.filter((t) => !GLOBAL_TABLES.has(t.name) && !hasTenantColumn(t.table));
    expect(missing.map((t) => t.name)).toEqual([]);
  });

  it("only allowlists tables that exist", () => {
    const names = new Set(tables.map((t) => t.name));
    expect([...GLOBAL_TABLES, ...RLS_EXEMPT_TABLES].filter((n) => !names.has(n))).toEqual([]);
  });

  it("enables and forces RLS on every tenant table (and audit_logs)", async () => {
    const result = await ownerDb.execute<{ relname: string }>(
      sql`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and c.relforcerowsecurity`,
    );
    const protectedTables = new Set(result.rows.map((r) => r.relname));
    const expected = tables
      .map((t) => t.name)
      .filter((n) => (!GLOBAL_TABLES.has(n) && !RLS_EXEMPT_TABLES.has(n)) || n === "audit_logs");
    expect(expected.filter((n) => !protectedTables.has(n))).toEqual([]);
    expect([...protectedTables].sort()).toEqual(expected.sort());
  });

  it("keeps password reset links away from the app's own database user", async () => {
    // 42501: insufficient_privilege
    await expect(appDb.execute(sql`select * from password_resets`)).rejects.toMatchObject({
      cause: { code: "42501" },
    });
  });
});
