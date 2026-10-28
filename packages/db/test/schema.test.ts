import { describe, expect, it } from "vitest";
import { GLOBAL_TABLES, hasTenantColumn, listTables } from "../src/scoped";

describe("schema tenancy", () => {
  const tables = listTables();

  it("defines every table from the data model", () => {
    expect(tables.length).toBe(27);
  });

  it("requires a non-null organizationId on every tenant table", () => {
    const missing = tables.filter((t) => !GLOBAL_TABLES.has(t.name) && !hasTenantColumn(t.table));
    expect(missing.map((t) => t.name)).toEqual([]);
  });

  it("only allowlists tables that exist", () => {
    const names = new Set(tables.map((t) => t.name));
    expect([...GLOBAL_TABLES].filter((n) => !names.has(n))).toEqual([]);
  });
});
