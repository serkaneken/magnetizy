import type { Queryable } from "@ai-asistan/db";
import { sectorGroups, sectorTemplates } from "@ai-asistan/db/schema";
import { and, eq, ne } from "drizzle-orm";

export interface VisitCard {
  groupSlug: string;
  groupNameTr: string;
  groupNameEn: string;
  /** The one offer to lead with: the idea that shows its value fastest in the trial week. */
  offer: { sector: string; name: string; painPoint: string; aiAction: string; trialWin: string; kpi: string };
  complianceNotes: string;
  /** Upsell modules from other engines in the same group, folded away on the card. */
  extras: { name: string; sector: string; trialWin: string }[];
}

const MAX_EXTRAS = 4;

/** Global catalog read; the card's text comes from the spreadsheet, never invented. */
export async function buildVisitCard(tx: Queryable, templateId: string): Promise<VisitCard | null> {
  const [row] = await tx
    .select({ template: sectorTemplates, group: sectorGroups })
    .from(sectorTemplates)
    .innerJoin(sectorGroups, eq(sectorGroups.id, sectorTemplates.sectorGroupId))
    .where(eq(sectorTemplates.id, templateId));
  if (!row) return null;
  const { template: t, group } = row;

  const others = await tx
    .select({
      name: sectorTemplates.name,
      sector: sectorTemplates.sector,
      trialWin: sectorTemplates.trialWin,
      engine: sectorTemplates.engine,
      difficulty: sectorTemplates.difficulty,
    })
    .from(sectorTemplates)
    .where(
      and(
        eq(sectorTemplates.sectorGroupId, t.sectorGroupId),
        ne(sectorTemplates.engine, t.engine),
        eq(sectorTemplates.isActive, true),
      ),
    );

  // Same sector first, then easiest; one module per engine so the upsell isn't repetitive
  const ranked = others.sort(
    (a, b) => Number(b.sector === t.sector) - Number(a.sector === t.sector) || a.difficulty - b.difficulty,
  );
  const seenEngines = new Set<number>();
  const extras = ranked
    .filter((o) => !seenEngines.has(o.engine) && seenEngines.add(o.engine))
    .slice(0, MAX_EXTRAS)
    .map(({ name, sector, trialWin }) => ({ name, sector, trialWin }));

  return {
    groupSlug: group.slug,
    groupNameTr: group.nameTr,
    groupNameEn: group.nameEn,
    offer: {
      sector: t.sector,
      name: t.name,
      painPoint: t.painPoint,
      aiAction: t.aiAction,
      trialWin: t.trialWin,
      kpi: t.kpi,
    },
    complianceNotes: t.complianceNotes,
    extras,
  };
}
