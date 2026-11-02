import { withSystemAccess, withTenant } from "@ai-asistan/db";
import {
  businessProfiles,
  conversations,
  memberships,
  metricEvents,
  organizations,
  prospects,
  sectorGroups,
  sectorTemplates,
  users,
} from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, ownerDb, resetTenants, systemDb } from "@ai-asistan/db/testing";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resolveChannelRoute } from "@ai-asistan/db";
import { handleWebchatMessage, loadPublicPage } from "../src/messaging";
import { HashingEmbeddingProvider } from "@ai-asistan/ai";
import {
  brandForeground,
  buildVisitCard,
  claimHandover,
  consumePasswordReset,
  createDemo,
  createPasswordReset,
  findPasswordReset,
  createHandover,
  DemoError,
  findHandover,
  HandoverError,
  getDemoKey,
  loadPlaybook,
  sampleServices,
  createProspect,
  deleteProspect,
  listProspects,
  loadCommandCenter,
  prospectInputSchema,
  setProspectStatus,
} from "../src/founder";

let kuafor: string;
let klinik: string;

/** Global catalog fixtures: two groups, a sellable idea each, plus upsell ideas from other engines. */
beforeAll(async () => {
  await ownerDb.execute(sql`truncate table prospects, sector_templates, sector_groups cascade`);
  const [beauty, health] = await ownerDb
    .insert(sectorGroups)
    .values([
      { slug: "guzellik-bakim", nameTr: "Güzellik & Bakım", nameEn: "Beauty", sortOrder: 1 },
      { slug: "saglik", nameTr: "Sağlık", nameEn: "Health", sortOrder: 2 },
    ])
    .returning();
  const base = { painPoint: "p", aiAction: "a", kpi: "k", complianceNotes: "c" };
  const rows = await ownerDb
    .insert(sectorTemplates)
    .values([
      {
        ...base,
        code: 1,
        engine: 1,
        sectorGroupId: beauty!.id,
        sector: "Kuaför",
        name: "Randevu asistanı",
        trialWin: "İlk hafta 5 randevu",
        priceTier: "medium",
        difficulty: 1,
      },
      {
        ...base,
        code: 2,
        engine: 2,
        sectorGroupId: beauty!.id,
        sector: "Kuaför",
        name: "Yorum cevaplayıcı",
        trialWin: "w",
        priceTier: "low",
        difficulty: 2,
      },
      {
        ...base,
        code: 3,
        engine: 2,
        sectorGroupId: beauty!.id,
        sector: "Spa",
        name: "Spa yorumları",
        trialWin: "w",
        priceTier: "low",
        difficulty: 1,
      },
      {
        ...base,
        code: 4,
        engine: 7,
        sectorGroupId: beauty!.id,
        sector: "Spa",
        name: "Hatırlatma",
        trialWin: "w",
        priceTier: "low",
        difficulty: 3,
      },
      {
        ...base,
        code: 5,
        engine: 1,
        sectorGroupId: health!.id,
        sector: "Klinik",
        name: "İptal doldurma",
        trialWin: "w",
        priceTier: "high",
        difficulty: 4,
      },
    ])
    .returning();
  kuafor = rows[0]!.id;
  klinik = rows[4]!.id;
});

beforeEach(resetTenants);
afterAll(closeAll);

const system = <T>(fn: Parameters<typeof withSystemAccess<T>>[1]) =>
  withSystemAccess("test: founder command center", fn, {}, systemDb);

describe("command center", () => {
  it("recommends the group with the best prior and counts the funnel", async () => {
    const org = await createOrg("salon");
    await createOrg("empty");
    await withTenant(
      { organizationId: org.id, locationScope: "all" },
      (db) => db.insert(businessProfiles, { sectorTemplateId: kuafor, displayName: "Salon" }),
      appDb,
    );

    const cc = await system((tx) => loadCommandCenter(tx));

    // Kuaför: difficulty 1, medium price (0.7) beats Klinik: difficulty 4, high price (0.4)
    expect(cc.recommendation).toMatchObject({ slug: "guzellik-bakim", isPrior: true, trials: 1 });
    expect(cc.recommendation?.bestTemplate?.id).toBe(kuafor);
    expect(cc.groups.map((g) => g.slug)).toEqual(["guzellik-bakim", "saglik"]);
    expect(cc.funnel).toMatchObject({ organizations: 2, sector: 1, details: 0 });
    expect(cc.organizations.find((o) => o.name === "salon")).toMatchObject({
      sector: "Kuaför",
      nextStep: "details",
    });
  });

  it("does not count running trials as lost", async () => {
    for (let i = 0; i < 6; i++) {
      const org = await createOrg(`running-${i}`);
      await withTenant(
        { organizationId: org.id, locationScope: "all" },
        (db) => db.insert(businessProfiles, { sectorTemplateId: klinik, displayName: "Klinik" }),
        appDb,
      );
    }
    const health = (await system((tx) => loadCommandCenter(tx))).groups.find((g) => g.slug === "saglik");
    // createOrg sets no trial end, so none of the six trials is decided: the prior still applies
    expect(health).toMatchObject({ trials: 6, conversion: null, isPrior: true });
    expect(health?.score).toBeGreaterThan(0);
  });

  it("is audited on every read", async () => {
    await system((tx) => loadCommandCenter(tx));
    const audit = await systemDb.execute<{ reason: string }>(
      sql`select metadata->>'reason' as reason from audit_logs where action = 'system_access'`,
    );
    expect(audit.rows.map((r) => r.reason)).toContain("test: founder command center");
  });
});

describe("prospects", () => {
  it("tracks a business once per Google place and counts it for its group", async () => {
    const input = prospectInputSchema.parse({
      businessName: "Yıldız Kuaför",
      sectorTemplateId: kuafor,
      district: "Kadıköy",
      googlePlaceId: "place-1",
      source: "google",
    });
    const first = await system((tx) => createProspect(tx, input));
    const duplicate = await system((tx) => createProspect(tx, input));
    expect(first).toMatchObject({ sector: "Kuaför", status: "reached" });
    expect(duplicate).toBeNull();

    await system((tx) => setProspectStatus(tx, first!.id, "trial"));
    const [listed] = await system((tx) => listProspects(tx));
    expect(listed).toMatchObject({
      businessName: "Yıldız Kuaför",
      status: "trial",
      templateName: "Randevu asistanı",
    });

    const cc = await system((tx) => loadCommandCenter(tx));
    expect(cc.groups.find((g) => g.slug === "guzellik-bakim")?.prospectsReached).toBe(1);
  });

  it("can be deleted", async () => {
    const input = prospectInputSchema.parse({ businessName: "Silinecek", sectorTemplateId: kuafor });
    const row = await system((tx) => createProspect(tx, input));
    expect(await system((tx) => deleteProspect(tx, row!.id))).toBe(true);
    expect(await system((tx) => listProspects(tx))).toEqual([]);
  });

  it("is invisible to the application role", async () => {
    await expect(appDb.execute(sql`select count(*) from prospects`)).rejects.toThrow();
  });
});

describe("visit card", () => {
  it("leads with the offer and adds one upsell per other engine, same sector first", async () => {
    const card = await system((tx) => buildVisitCard(tx, kuafor));
    expect(card?.offer).toMatchObject({
      sector: "Kuaför",
      name: "Randevu asistanı",
      trialWin: "İlk hafta 5 randevu",
    });
    expect(card?.extras.map((e) => e.name)).toEqual(["Yorum cevaplayıcı", "Hatırlatma"]);
  });

  it("returns null for an unknown template", async () => {
    await system(async (tx) => {
      const [t] = await tx.select().from(sectorTemplates).where(eq(sectorTemplates.id, klinik));
      expect(t).toBeDefined();
    });
    expect(await system((tx) => buildVisitCard(tx, "00000000-0000-4000-8000-000000000000"))).toBeNull();
  });
});

describe("sales demo", () => {
  it("builds a routable demo business that stays out of the metrics", async () => {
    const prospect = await system((tx) =>
      createProspect(tx, prospectInputSchema.parse({ businessName: "FitPower", sectorTemplateId: kuafor })),
    );
    const demo = await system((tx) =>
      createDemo(tx, {
        prospectId: prospect!.id,
        businessName: "FitPower Kocamustafapaşa",
        sectorTemplateId: kuafor,
        brandColor: "#E11D48",
        city: "İstanbul",
        services: [
          { name: "Aylık üyelik", price: "1.500" },
          { name: "Deneme dersi", price: "" },
        ],
      }),
    );

    const route = await resolveChannelRoute("webchat", demo.webchatKey, appDb);
    expect(route?.organizationId).toBe(demo.organizationId);
    const page = await loadPublicPage(route!, appDb);
    expect(page).toMatchObject({
      businessName: "FitPower Kocamustafapaşa",
      brandColor: "#e11d48",
      catalog: [
        { name: "Aylık üyelik", priceMinor: 150000 },
        { name: "Deneme dersi", priceMinor: null },
      ],
    });

    const cc = await system((tx) => loadCommandCenter(tx));
    expect(cc.organizations.map((o) => o.name)).not.toContain("FitPower Kocamustafapaşa");

    // Rebuilding replaces the previous demo
    const again = await system((tx) =>
      createDemo(tx, {
        prospectId: prospect!.id,
        businessName: "FitPower",
        sectorTemplateId: kuafor,
        brandColor: "#000000",
        services: [{ name: "Aylık üyelik", price: "1500" }],
      }),
    );
    expect(await resolveChannelRoute("webchat", demo.webchatKey, appDb)).toBeNull();
    expect(await system((tx) => getDemoKey(tx, again.organizationId))).toBe(again.webchatKey);
  });

  it("never deletes a real business when rebuilding, whatever the demo pointer says", async () => {
    const customer = await createOrg("real-customer");
    const prospect = await system((tx) =>
      createProspect(tx, prospectInputSchema.parse({ businessName: "Karışık", sectorTemplateId: kuafor })),
    );
    // A corrupted pointer: the "demo" is someone's real business
    await system((tx) =>
      tx.update(prospects).set({ demoOrganizationId: customer.id }).where(eq(prospects.id, prospect!.id)),
    );
    await system((tx) =>
      createDemo(tx, {
        prospectId: prospect!.id,
        businessName: "Karışık",
        sectorTemplateId: kuafor,
        brandColor: "#000000",
        services: [{ name: "Kesim", price: "300" }],
      }),
    );
    const [still] = await system((tx) =>
      tx.select().from(organizations).where(eq(organizations.id, customer.id)),
    );
    expect(still).toBeDefined();
  });

  it("picks readable text on light and dark brand colors", () => {
    expect(brandForeground("#ffd400")).toBe("#111111");
    expect(brandForeground("#1e3a8a")).toBe("#ffffff");
    expect(sampleServices("Spor salonu")).toContain("Aylık üyelik");
  });
});

describe("demo handover", () => {
  it("turns the demo into the owner's business with one link", async () => {
    const prospect = await system((tx) =>
      createProspect(tx, prospectInputSchema.parse({ businessName: "FitPower", sectorTemplateId: kuafor })),
    );
    await expect(system((tx) => createHandover(tx, prospect!.id))).rejects.toThrow(HandoverError);
    const demo = await system((tx) =>
      createDemo(tx, {
        prospectId: prospect!.id,
        businessName: "FitPower Kocamustafapaşa",
        sectorTemplateId: kuafor,
        brandColor: "#E11D48",
        services: [{ name: "Aylık üyelik", price: "1.500" }],
      }),
    );
    // The founder tried the demo in front of the owner: that chat must not count as a customer
    const route = await resolveChannelRoute("webchat", demo.webchatKey, appDb);
    await handleWebchatMessage(
      route!,
      { visitorId: "visitor-founder-visit-01", message: "Merhaba" },
      {
        model: {
          model: "fake",
          generate: async () => ({
            reply: "Merhaba!",
            intent: "small_talk" as const,
            confidence: 1,
            needsHuman: false,
            handoffReason: null,
            sourceIds: [],
            missingInfo: null,
            booking: null,
          }),
        },
        embedder: new HashingEmbeddingProvider(),
        db: appDb,
      },
    );

    const now = new Date("2026-11-02T10:00:00Z");
    const token = await system((tx) => createHandover(tx, prospect!.id, now));
    // Only a keyed hash is stored
    const [stored] = await system((tx) => tx.select().from(prospects).where(eq(prospects.id, prospect!.id)));
    expect(stored?.handoverTokenHash).not.toBe(token);
    expect(await system((tx) => findHandover(tx, token, now))).toMatchObject({
      status: "open",
      businessName: "FitPower Kocamustafapaşa",
    });
    // Expired after 7 days; nonsense tokens find nothing
    expect(await system((tx) => findHandover(tx, token, new Date("2026-11-10T10:00:00Z")))).toEqual({
      status: "expired",
    });
    expect(await system((tx) => findHandover(tx, "x".repeat(32), now))).toBeNull();

    const [user] = await ownerDb
      .insert(users)
      .values({ name: "Emre", email: `handover-${Date.now()}@example.com`, emailVerified: true })
      .returning();
    try {
      const orgId = await system((tx) => claimHandover(tx, { token, userId: user!.id }, now));
      expect(orgId).toBe(demo.organizationId);

      const [org] = await system((tx) => tx.select().from(organizations).where(eq(organizations.id, orgId)));
      expect(org).toMatchObject({
        isDemo: false,
        createdAt: now,
        trialEndsAt: new Date("2026-11-09T10:00:00Z"),
      });
      const [member] = await system((tx) =>
        tx.select().from(memberships).where(eq(memberships.organizationId, orgId)),
      );
      expect(member).toMatchObject({ userId: user!.id, role: "owner" });
      const [after] = await system((tx) => tx.select().from(prospects).where(eq(prospects.id, prospect!.id)));
      expect(after).toMatchObject({ status: "trial", organizationId: orgId, demoOrganizationId: null });
      expect(after?.handoverClaimedAt).toEqual(now);

      // The visit's chat is kept but out of the inbox and the results
      const owner = { organizationId: orgId, locationScope: "all" as const };
      const chats = await withTenant(owner, (db) => db.select(conversations), appDb);
      expect(chats.every((c) => c.isTest)).toBe(true);
      expect(await withTenant(owner, (db) => db.select(metricEvents), appDb)).toHaveLength(0);
      // Everything the founder prepared is now the owner's, unchanged
      expect(await loadPublicPage(route!, appDb)).toMatchObject({
        businessName: "FitPower Kocamustafapaşa",
        catalog: [{ name: "Aylık üyelik", priceMinor: 150000 }],
      });

      // The visit card cannot build a second demo for a customer
      await expect(
        system((tx) =>
          createDemo(tx, {
            prospectId: prospect!.id,
            businessName: "FitPower",
            sectorTemplateId: kuafor,
            brandColor: "#000000",
            services: [{ name: "Aylık üyelik", price: "1500" }],
          }),
        ),
      ).rejects.toThrow(DemoError);

      // The link hands over once; afterwards it only leads the owner back to their business
      expect(await system((tx) => findHandover(tx, token, new Date("2026-12-20T10:00:00Z")))).toEqual({
        status: "claimed",
        organizationId: orgId,
        businessName: "FitPower Kocamustafapaşa",
      });
      await expect(system((tx) => claimHandover(tx, { token, userId: user!.id }, now))).rejects.toThrow(
        HandoverError,
      );
    } finally {
      await ownerDb.delete(users).where(eq(users.id, user!.id));
    }
  });
});

describe("password reset links", () => {
  it("lets a customer set a new password once, within a day, with the newest link only", async () => {
    const [founder, customer] = await ownerDb
      .insert(users)
      .values([
        { name: "Kurucu", email: `reset-founder-${Date.now()}@example.com`, emailVerified: true },
        { name: "Ayşe", email: `reset-owner-${Date.now()}@example.com`, emailVerified: true },
      ])
      .returning();
    try {
      const now = new Date("2026-11-02T10:00:00Z");
      const input = { userId: customer!.id, createdByUserId: founder!.id };
      const first = await system((tx) => createPasswordReset(tx, input, now));
      const second = await system((tx) => createPasswordReset(tx, input, now));

      // A new link replaces the old one
      expect(await system((tx) => findPasswordReset(tx, first, now))).toBeNull();
      expect(await system((tx) => findPasswordReset(tx, second, now))).toMatchObject({ name: "Ayşe" });
      // Expires after 24 hours
      expect(
        await system((tx) => findPasswordReset(tx, second, new Date("2026-11-03T10:00:01Z"))),
      ).toBeNull();

      expect(await system((tx) => consumePasswordReset(tx, second, now))).toBe(customer!.id);
      // Works once
      expect(await system((tx) => consumePasswordReset(tx, second, now))).toBeNull();
      expect(await system((tx) => consumePasswordReset(tx, "x".repeat(32), now))).toBeNull();
    } finally {
      await ownerDb.delete(users).where(inArray(users.id, [founder!.id, customer!.id]));
    }
  });

  it("shows each customer's owner in the command center, for support", async () => {
    const org = await createOrg("salon-owner");
    const [owner] = await ownerDb
      .insert(users)
      .values({ name: "Sahip", email: `cc-owner-${Date.now()}@example.com`, emailVerified: true })
      .returning();
    try {
      await ownerDb.insert(memberships).values({ organizationId: org.id, userId: owner!.id, role: "owner" });
      const cc = await system((tx) => loadCommandCenter(tx));
      expect(cc.organizations.find((o) => o.id === org.id)?.owner).toMatchObject({ name: "Sahip" });
    } finally {
      await ownerDb.delete(users).where(eq(users.id, owner!.id));
    }
  });
});

describe("playbook", () => {
  it("lists each group's sellable sectors with their pipeline and upsells, best group first", async () => {
    await system((tx) =>
      createProspect(
        tx,
        prospectInputSchema.parse({ businessName: "Salon A", sectorTemplateId: kuafor, district: "Kadıköy" }),
      ),
    );
    const playbook = await system((tx) => loadPlaybook(tx));
    expect(playbook[0]?.slug).toBe("guzellik-bakim");
    const beauty = playbook[0]!;
    expect(beauty.sectors).toHaveLength(1);
    expect(beauty.sectors[0]).toMatchObject({
      sector: "Kuaför",
      trialWin: "İlk hafta 5 randevu",
      prospects: [{ businessName: "Salon A", status: "reached", area: "Kadıköy" }],
    });
    expect(beauty.upsells.map((u) => u.name).sort()).toEqual([
      "Hatırlatma",
      "Spa yorumları",
      "Yorum cevaplayıcı",
    ]);
  });
});
