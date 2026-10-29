import { withSystemAccess, withTenant } from "@ai-asistan/db";
import { businessProfiles, sectorGroups, sectorTemplates } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, ownerDb, resetTenants, systemDb } from "@ai-asistan/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resolveChannelRoute } from "@ai-asistan/db";
import { loadPublicPage } from "../src/messaging";
import {
  brandForeground,
  buildVisitCard,
  createDemo,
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

  it("picks readable text on light and dark brand colors", () => {
    expect(brandForeground("#ffd400")).toBe("#111111");
    expect(brandForeground("#1e3a8a")).toBe("#ffffff");
    expect(sampleServices("Spor salonu")).toContain("Aylık üyelik");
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
