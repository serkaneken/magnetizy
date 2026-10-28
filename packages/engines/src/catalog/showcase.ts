import type { Queryable } from "@ai-asistan/db";
import { sectorGroups, sectorTemplates } from "@ai-asistan/db/schema";
import { asc, eq } from "drizzle-orm";
import { SELECTABLE_ENGINE } from "../onboarding/service";

export interface ShowcaseGroup {
  slug: string;
  nameTr: string;
  nameEn: string;
  /** The easiest sellable idea in the group, as written in the product catalog spreadsheet. */
  featured: { sector: string; name: string; painPoint: string; trialWin: string } | null;
  sectors: string[];
}

export interface Showcase {
  ideas: number;
  groups: ShowcaseGroup[];
  engines: number;
}

/** Public marketing data, read from the global catalog only (no tenant data). */
export async function loadShowcase(db: Queryable): Promise<Showcase> {
  const rows = await db
    .select({
      slug: sectorGroups.slug,
      nameTr: sectorGroups.nameTr,
      nameEn: sectorGroups.nameEn,
      engine: sectorTemplates.engine,
      sector: sectorTemplates.sector,
      name: sectorTemplates.name,
      painPoint: sectorTemplates.painPoint,
      trialWin: sectorTemplates.trialWin,
      difficulty: sectorTemplates.difficulty,
    })
    .from(sectorTemplates)
    .innerJoin(sectorGroups, eq(sectorGroups.id, sectorTemplates.sectorGroupId))
    .where(eq(sectorTemplates.isActive, true))
    .orderBy(asc(sectorGroups.sortOrder), asc(sectorTemplates.difficulty), asc(sectorTemplates.code));

  const groups = new Map<string, ShowcaseGroup>();
  for (const r of rows) {
    const group = groups.get(r.slug) ?? {
      slug: r.slug,
      nameTr: r.nameTr,
      nameEn: r.nameEn,
      featured: null,
      sectors: [],
    };
    if (!group.featured && r.engine === SELECTABLE_ENGINE) {
      group.featured = { sector: r.sector, name: r.name, painPoint: r.painPoint, trialWin: r.trialWin };
    }
    if (!group.sectors.includes(r.sector)) group.sectors.push(r.sector);
    groups.set(r.slug, group);
  }
  return {
    ideas: rows.length,
    engines: new Set(rows.map((r) => r.engine)).size,
    // Only groups the assistant can be sold to today
    groups: [...groups.values()].filter((g) => g.featured),
  };
}
