import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/client";
import { scopedDb } from "../src/scoped";
import { catalogItems, organizations } from "../src/schema";
import { TEST_DATABASE_URL } from "./env";

const { db, pool } = createDb(TEST_DATABASE_URL);

async function createOrg(slug: string): Promise<string> {
  const [org] = await db.insert(organizations).values({ name: slug, slug }).returning();
  return org!.id;
}

describe("scopedDb", () => {
  let orgA: string;
  let orgB: string;

  beforeEach(async () => {
    await db.execute(sql`truncate table organizations cascade`);
    orgA = await createOrg("org-a");
    orgB = await createOrg("org-b");
    await scopedDb(db, orgA).insert(catalogItems, [
      { name: "Saç kesimi", priceMinor: 50_000 },
      { name: "Boya", priceMinor: 150_000 },
    ]);
    await scopedDb(db, orgB).insert(catalogItems, { name: "Diş taşı temizliği", priceMinor: 200_000 });
  });

  afterAll(async () => {
    await pool.end();
  });

  it("stamps organizationId on insert", async () => {
    const rows = await db.select().from(catalogItems).where(eq(catalogItems.organizationId, orgA));
    expect(rows).toHaveLength(2);
  });

  it("only reads the current tenant's rows", async () => {
    const a = await scopedDb(db, orgA).select(catalogItems);
    const b = await scopedDb(db, orgB).select(catalogItems);
    expect(a.map((r) => r.name).sort()).toEqual(["Boya", "Saç kesimi"]);
    expect(b.map((r) => r.name)).toEqual(["Diş taşı temizliği"]);
  });

  it("combines caller filters with the tenant filter", async () => {
    const [bItem] = await scopedDb(db, orgB).select(catalogItems);
    // Querying B's row id from A's scope must return nothing
    const leaked = await scopedDb(db, orgA).select(catalogItems, eq(catalogItems.id, bItem!.id));
    expect(leaked).toEqual([]);
  });

  it("cannot update or delete another tenant's rows", async () => {
    const updated = await scopedDb(db, orgA).update(catalogItems, { priceMinor: 1 });
    expect(updated).toHaveLength(2);
    const deleted = await scopedDb(db, orgA).delete(catalogItems);
    expect(deleted).toHaveLength(2);

    const [b] = await scopedDb(db, orgB).select(catalogItems);
    expect(b!.priceMinor).toBe(200_000);
  });

  it("ignores attempts to move a row to another tenant", async () => {
    const set = { name: "Hijacked", organizationId: orgB } as unknown as { name: string };
    await scopedDb(db, orgA).update(catalogItems, set);
    expect(await scopedDb(db, orgB).select(catalogItems)).toHaveLength(1);
    expect(await scopedDb(db, orgA).select(catalogItems)).toHaveLength(2);
  });

  it("rejects an empty organizationId", () => {
    expect(() => scopedDb(db, "")).toThrow();
  });
});
