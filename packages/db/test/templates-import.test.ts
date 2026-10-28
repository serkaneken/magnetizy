import { count, eq, sql } from "drizzle-orm";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/client";
import { sectorGroups, sectorTemplates } from "../src/schema";
import { importTemplates, readTemplatesFile } from "../src/templates/import";
import type { TemplateRow } from "../src/templates/parse";
import { TEST_DATABASE_URL } from "./env";

const XLSX = fileURLToPath(new URL("../../../docs/AI_Hizmet_Fikirleri.xlsx", import.meta.url));
const { db, pool } = createDb(TEST_DATABASE_URL);

describe("importTemplates", () => {
  let rows: TemplateRow[];

  beforeAll(async () => {
    await db.execute(sql`truncate table prospects, sector_templates, sector_groups cascade`);
    rows = await readTemplatesFile(XLSX);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("imports 100 templates and 12 groups", async () => {
    await importTemplates(db, rows);
    const [templates] = await db.select({ n: count() }).from(sectorTemplates);
    const [groups] = await db.select({ n: count() }).from(sectorGroups);
    expect(templates!.n).toBe(100);
    expect(groups!.n).toBe(12);
  });

  it("is idempotent and preserves curated fields on re-import", async () => {
    await db.update(sectorTemplates).set({ systemPrompt: "curated" }).where(eq(sectorTemplates.code, 1));

    const edited = rows.map((r) => (r.code === 1 ? { ...r, name: "Renamed in Excel" } : r));
    await importTemplates(db, edited);
    await importTemplates(db, edited);

    const [templates] = await db.select({ n: count() }).from(sectorTemplates);
    expect(templates!.n).toBe(100);
    const [first] = await db.select().from(sectorTemplates).where(eq(sectorTemplates.code, 1));
    expect(first!.name).toBe("Renamed in Excel");
    expect(first!.systemPrompt).toBe("curated");
  });

  it("links templates to the right group", async () => {
    const [row] = await db
      .select({ slug: sectorGroups.slug })
      .from(sectorTemplates)
      .innerJoin(sectorGroups, eq(sectorTemplates.sectorGroupId, sectorGroups.id))
      .where(eq(sectorTemplates.code, 1));
    expect(row!.slug).toBe("otomotiv");
  });
});
