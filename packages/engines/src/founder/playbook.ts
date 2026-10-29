import type { Queryable } from "@ai-asistan/db";
import { prospects, sectorGroups, sectorTemplates } from "@ai-asistan/db/schema";
import { asc, eq } from "drizzle-orm";
import { SELECTABLE_ENGINE } from "../onboarding/service";
import { loadCommandCenter } from "./command-center";

export interface PlaybookProspect {
  id: string;
  businessName: string;
  status: "reached" | "trial" | "paid" | "lost";
  area: string;
}

export interface PlaybookSector {
  templateId: string;
  sector: string;
  name: string;
  painPoint: string;
  aiAction: string;
  trialWin: string;
  kpi: string;
  complianceNotes: string;
  difficulty: number;
  prospects: PlaybookProspect[];
}

export interface PlaybookGroup {
  slug: string;
  nameTr: string;
  nameEn: string;
  score: number | null;
  isPrior: boolean;
  /** What can be sold today (the messaging engine), easiest first. */
  sectors: PlaybookSector[];
  /** Ideas from the other engines in the group: the upsell once a business is a customer. */
  upsells: { name: string; sector: string; trialWin: string; engine: number }[];
}

/**
 * The founder's hunting list: every sector's pain, carrot and pipeline, ordered like the
 * command center (attack score). Reads across tenants: call inside withSystemAccess().
 */
export async function loadPlaybook(tx: Queryable): Promise<PlaybookGroup[]> {
  const cc = await loadCommandCenter(tx);
  const templates = await tx
    .select({
      id: sectorTemplates.id,
      groupSlug: sectorGroups.slug,
      engine: sectorTemplates.engine,
      sector: sectorTemplates.sector,
      name: sectorTemplates.name,
      painPoint: sectorTemplates.painPoint,
      aiAction: sectorTemplates.aiAction,
      trialWin: sectorTemplates.trialWin,
      kpi: sectorTemplates.kpi,
      complianceNotes: sectorTemplates.complianceNotes,
      difficulty: sectorTemplates.difficulty,
    })
    .from(sectorTemplates)
    .innerJoin(sectorGroups, eq(sectorGroups.id, sectorTemplates.sectorGroupId))
    .where(eq(sectorTemplates.isActive, true))
    .orderBy(asc(sectorTemplates.difficulty), asc(sectorTemplates.code));
  const pipeline = await tx
    .select({
      id: prospects.id,
      templateId: prospects.sectorTemplateId,
      businessName: prospects.businessName,
      status: prospects.status,
      district: prospects.district,
      city: prospects.city,
    })
    .from(prospects)
    .orderBy(asc(prospects.businessName));

  return cc.groups.map((g) => {
    const inGroup = templates.filter((t) => t.groupSlug === g.slug);
    return {
      slug: g.slug,
      nameTr: g.nameTr,
      nameEn: g.nameEn,
      score: g.score,
      isPrior: g.isPrior,
      sectors: inGroup
        .filter((t) => t.engine === SELECTABLE_ENGINE)
        .map(({ id, engine: _engine, groupSlug: _slug, ...t }) => ({
          templateId: id,
          ...t,
          prospects: pipeline
            .filter((p) => p.templateId === id)
            .map((p) => ({
              id: p.id,
              businessName: p.businessName,
              status: p.status,
              area: [p.district, p.city].filter(Boolean).join(", "),
            })),
        })),
      upsells: inGroup
        .filter((t) => t.engine !== SELECTABLE_ENGINE)
        .map((t) => ({ name: t.name, sector: t.sector, trialWin: t.trialWin, engine: t.engine })),
    };
  });
}
