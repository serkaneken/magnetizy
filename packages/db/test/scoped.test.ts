import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { catalogItems } from "../src/schema";
import { withTenant, type TenantContext } from "../src/tenant";
import { appDb, closeAll, createOrg, resetTenants } from "./db";

const all = (organizationId: string): TenantContext => ({ organizationId, locationScope: "all" });

describe("scopedDb (inside withTenant)", () => {
  let orgA: string;
  let orgB: string;

  beforeEach(async () => {
    await resetTenants();
    orgA = (await createOrg("org-a")).id;
    orgB = (await createOrg("org-b")).id;
    await withTenant(
      all(orgA),
      (db) =>
        db.insert(catalogItems, [
          { name: "Saç kesimi", priceMinor: 50_000 },
          { name: "Boya", priceMinor: 150_000 },
        ]),
      appDb,
    );
    await withTenant(
      all(orgB),
      (db) => db.insert(catalogItems, { name: "Diş taşı temizliği", priceMinor: 200_000 }),
      appDb,
    );
  });

  afterAll(closeAll);

  it("stamps organizationId on insert", async () => {
    const rows = await withTenant(all(orgA), (db) => db.select(catalogItems), appDb);
    expect(rows.every((r) => r.organizationId === orgA)).toBe(true);
  });

  it("only reads the current tenant's rows", async () => {
    const a = await withTenant(all(orgA), (db) => db.select(catalogItems), appDb);
    const b = await withTenant(all(orgB), (db) => db.select(catalogItems), appDb);
    expect(a.map((r) => r.name).sort()).toEqual(["Boya", "Saç kesimi"]);
    expect(b.map((r) => r.name)).toEqual(["Diş taşı temizliği"]);
  });

  it("combines caller filters with the tenant filter", async () => {
    const [bItem] = await withTenant(all(orgB), (db) => db.select(catalogItems), appDb);
    const leaked = await withTenant(
      all(orgA),
      (db) => db.select(catalogItems, eq(catalogItems.id, bItem!.id)),
      appDb,
    );
    expect(leaked).toEqual([]);
  });

  it("ignores attempts to move a row to another tenant", async () => {
    const set = { name: "Hijacked", organizationId: orgB } as unknown as { name: string };
    await withTenant(all(orgA), (db) => db.update(catalogItems, set), appDb);
    expect(await withTenant(all(orgB), (db) => db.select(catalogItems), appDb)).toHaveLength(1);
  });

  it("rejects an invalid organizationId", async () => {
    await expect(withTenant(all("not-a-uuid"), (db) => db.select(catalogItems), appDb)).rejects.toThrow();
  });
});
