import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  catalogItems,
  contacts,
  conversations,
  locations,
  messages,
  prospects,
  sectorGroups,
} from "../src/schema";
import { locationScopeFor, withSystemAccess, withTenant, type TenantContext } from "../src/tenant";
import { appDb, closeAll, createOrg, openAppDb, resetTenants, systemDb, type OrgFixture } from "./db";

const all = (organizationId: string): TenantContext => ({ organizationId, locationScope: "all" });

/** Drizzle wraps the Postgres error; match on the underlying message. */
async function expectDbError(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, "expected the query to fail").toBeInstanceOf(Error);
  const cause = (error as Error & { cause?: Error }).cause;
  expect(cause?.message ?? (error as Error).message).toMatch(pattern);
}

/** RLS is checked with raw SQL too, bypassing scopedDb, to prove the database alone holds the line. */
async function rawCount(ctx: TenantContext | null, table: string): Promise<number> {
  return appDb.transaction(async (tx) => {
    if (ctx) {
      const scope = ctx.locationScope === "all" ? "all" : ctx.locationScope.join(",");
      await tx.execute(
        sql`select set_config('app.current_org_id', ${ctx.organizationId}, true), set_config('app.location_scope', ${scope}, true)`,
      );
    }
    const result = await tx.execute<{ n: number }>(sql.raw(`select count(*)::int as n from "${table}"`));
    return result.rows[0]!.n;
  });
}

async function addConversation(org: OrgFixture, locationId: string): Promise<string> {
  return withTenant(
    all(org.id),
    async (db) => {
      const [contact] = await db.insert(contacts, { displayName: "Müşteri" });
      const [conversation] = await db.insert(conversations, {
        contactId: contact!.id,
        locationId,
        channel: "webchat",
      });
      await db.insert(messages, {
        conversationId: conversation!.id,
        role: "customer",
        content: "Merhaba",
        channel: "webchat",
        status: "received",
      });
      return conversation!.id;
    },
    appDb,
  );
}

describe("row level security", () => {
  let a: OrgFixture;
  let b: OrgFixture;

  beforeEach(async () => {
    await resetTenants();
    a = await createOrg("org-a");
    b = await createOrg("org-b");
    await addConversation(a, a.mainLocationId);
    await addConversation(b, b.mainLocationId);
    await withTenant(
      all(b.id),
      (db) => db.insert(catalogItems, { name: "B fiyatı", priceMinor: 100 }),
      appDb,
    );
  });

  afterAll(closeAll);

  describe("a) cross-tenant isolation", () => {
    it("cannot read another tenant's rows, even with raw SQL", async () => {
      expect(await rawCount(all(a.id), "conversations")).toBe(1);
      expect(await rawCount(all(a.id), "catalog_items")).toBe(0);
      const leaked = await withTenant(
        all(a.id),
        (_db, tx) => tx.select().from(conversations).where(eq(conversations.organizationId, b.id)),
        appDb,
      );
      expect(leaked).toEqual([]);
    });

    it("cannot update or delete another tenant's rows", async () => {
      const updated = await withTenant(
        all(a.id),
        (_db, tx) =>
          tx
            .update(catalogItems)
            .set({ priceMinor: 1 })
            .where(eq(catalogItems.organizationId, b.id))
            .returning(),
        appDb,
      );
      const deleted = await withTenant(
        all(a.id),
        (_db, tx) => tx.delete(catalogItems).where(eq(catalogItems.organizationId, b.id)).returning(),
        appDb,
      );
      expect(updated).toEqual([]);
      expect(deleted).toEqual([]);
      const [item] = await withTenant(all(b.id), (db) => db.select(catalogItems), appDb);
      expect(item!.priceMinor).toBe(100);
    });

    it("cannot insert rows into another tenant", async () => {
      await expectDbError(
        withTenant(
          all(a.id),
          (_db, tx) => tx.insert(catalogItems).values({ organizationId: b.id, name: "Sızma" }),
          appDb,
        ),
        /row-level security/,
      );
    });
  });

  describe("b) no tenant context", () => {
    it("returns no rows when set_config was never called", async () => {
      for (const table of ["conversations", "messages", "contacts", "locations", "catalog_items"]) {
        expect(await rawCount(null, table)).toBe(0);
      }
    });

    it("rejects writes without a tenant context", async () => {
      await expectDbError(
        appDb.insert(catalogItems).values({ organizationId: a.id, name: "x" }),
        /row-level security/,
      );
    });
  });

  describe("c) concurrency and pooling", () => {
    it("keeps tenant contexts apart in parallel requests", async () => {
      const read = (org: OrgFixture) =>
        withTenant(
          all(org.id),
          async (_db, tx) => {
            // Hold the transaction open so the two requests overlap
            await tx.execute(sql`select pg_sleep(0.2)`);
            return tx.select({ organizationId: conversations.organizationId }).from(conversations);
          },
          appDb,
        );

      const results = await Promise.all([read(a), read(b), read(a), read(b)]);
      expect(results.map((rows) => rows.map((r) => r.organizationId))).toEqual([
        [a.id],
        [b.id],
        [a.id],
        [b.id],
      ]);
    });

    it("does not leak the tenant to the next user of a pooled connection", async () => {
      const single = openAppDb(1);
      await withTenant(all(a.id), (db) => db.select(conversations), single);
      const after = await single.execute<{ org: string | null; n: number }>(
        sql`select current_setting('app.current_org_id', true) as org, (select count(*)::int from conversations) as n`,
      );
      expect(after.rows[0]!.org || null).toBeNull();
      expect(after.rows[0]!.n).toBe(0);
    });
  });

  describe("d) location scope", () => {
    let kadikoy: string;
    let besiktas: string;

    beforeEach(async () => {
      [kadikoy, besiktas] = (await withTenant(
        all(a.id),
        async (db) => {
          const rows = await db.insert(locations, [{ name: "Kadıköy" }, { name: "Beşiktaş" }]);
          return rows.map((r) => r.id);
        },
        appDb,
      )) as [string, string];
      await addConversation(a, kadikoy);
      await addConversation(a, besiktas);
      await withTenant(
        all(a.id),
        (db) =>
          db.insert(catalogItems, [
            { name: "Tüm şubeler", priceMinor: 100 },
            { name: "Sadece Beşiktaş", priceMinor: 200, locationId: besiktas },
          ]),
        appDb,
      );
    });

    it("derives the scope from the membership role", () => {
      expect(locationScopeFor("owner", [])).toBe("all");
      expect(locationScopeFor("admin", [])).toBe("all");
      expect(locationScopeFor("location_manager", [kadikoy])).toEqual([kadikoy]);
      expect(locationScopeFor("staff", [kadikoy])).toEqual([kadikoy]);
    });

    it("only shows a location manager their assigned locations", async () => {
      const manager: TenantContext = { organizationId: a.id, locationScope: [kadikoy] };
      const seen = await withTenant(
        manager,
        async (db) => ({
          locations: (await db.select(locations)).map((l) => l.name),
          conversations: (await db.select(conversations)).map((c) => c.locationId),
          messages: (await db.select(messages)).length,
          catalog: (await db.select(catalogItems)).map((c) => c.name),
        }),
        appDb,
      );

      expect(seen.locations).toEqual(["Kadıköy"]);
      expect(seen.conversations).toEqual([kadikoy]);
      expect(seen.messages).toBe(1);
      // Organization-wide rows (location_id null) stay visible
      expect(seen.catalog).toEqual(["Tüm şubeler"]);
    });

    it("prevents a location manager from writing to other locations", async () => {
      const manager: TenantContext = { organizationId: a.id, locationScope: [kadikoy] };
      await expectDbError(
        withTenant(manager, (db) => db.insert(catalogItems, { name: "x", locationId: besiktas }), appDb),
        /row-level security/,
      );
    });

    it("shows nothing location-specific to a member with no assigned locations", async () => {
      const unassigned: TenantContext = { organizationId: a.id, locationScope: [] };
      expect(await withTenant(unassigned, (db) => db.select(conversations), appDb)).toEqual([]);
    });

    it("lets owners and admins see every location", async () => {
      const rows = await withTenant(all(a.id), (db) => db.select(conversations), appDb);
      expect(rows).toHaveLength(3);
    });
  });

  describe("privileges", () => {
    it("keeps global catalogs read-only for the app role", async () => {
      await expect(appDb.select().from(sectorGroups)).resolves.toBeDefined();
      await expectDbError(
        appDb.insert(sectorGroups).values({ slug: "x", nameTr: "x", nameEn: "x" }),
        /permission denied/,
      );
    });

    it("hides the founder's prospects from the app role", async () => {
      await expectDbError(appDb.select().from(prospects), /permission denied/);
    });

    it("makes the audit log append-only for tenants", async () => {
      await withTenant(
        all(a.id),
        (_db, tx) => tx.insert(auditLogs).values({ organizationId: a.id, actorType: "user", action: "test" }),
        appDb,
      );
      await expectDbError(
        withTenant(all(a.id), (_db, tx) => tx.delete(auditLogs), appDb),
        /permission denied/,
      );
    });
  });

  describe("withSystemAccess", () => {
    it("reads across tenants and writes an audit row in the same transaction", async () => {
      const count = await withSystemAccess(
        "test: cross-tenant count",
        async (tx) => (await tx.select().from(conversations)).length,
        {},
        systemDb,
      );
      expect(count).toBe(2);

      // Read via the system role: under FORCE RLS even the table owner sees no audit rows
      const audit = await systemDb.execute<{ action: string; reason: string }>(
        sql`select action, metadata->>'reason' as reason from audit_logs where action = 'system_access'`,
      );
      expect(audit.rows).toEqual([{ action: "system_access", reason: "test: cross-tenant count" }]);
    });

    it("rolls back the audit row together with a failed job", async () => {
      await expect(
        withSystemAccess(
          "test: failing job",
          async () => {
            throw new Error("boom");
          },
          {},
          systemDb,
        ),
      ).rejects.toThrow("boom");
      // Nothing happened, so nothing to audit
      const audit = await systemDb.execute(
        sql`select 1 from audit_logs where metadata->>'reason' = 'test: failing job'`,
      );
      expect(audit.rows).toHaveLength(0);
    });

    it("requires a reason", async () => {
      await expect(withSystemAccess("  ", async () => 1, {}, systemDb)).rejects.toThrow(/reason/);
    });
  });
});
