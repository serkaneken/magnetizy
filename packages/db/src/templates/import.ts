import ExcelJS from "exceljs";
import { sql } from "drizzle-orm";
import type { Database } from "../client";
import { sectorGroups, sectorTemplates } from "../schema";
import { SECTOR_GROUPS, resolveSectorGroup } from "../../seed/sector-groups";
import { parseTemplateRows, type TemplateRow } from "./parse";

export interface ImportSummary {
  total: number;
  byEngine: Record<number, number>;
  byGroup: Record<string, number>;
  unmatchedSectors: string[];
}

export async function readTemplatesFile(path: string): Promise<TemplateRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  return parseTemplateRows(workbook);
}

export function summarize(rows: TemplateRow[]): ImportSummary {
  const summary: ImportSummary = { total: rows.length, byEngine: {}, byGroup: {}, unmatchedSectors: [] };
  for (const row of rows) {
    summary.byEngine[row.engine] = (summary.byEngine[row.engine] ?? 0) + 1;
    const { slug, matched } = resolveSectorGroup(row.sector);
    summary.byGroup[slug] = (summary.byGroup[slug] ?? 0) + 1;
    if (!matched) summary.unmatchedSectors.push(row.sector);
  }
  return summary;
}

/**
 * Idempotent: upserts sector groups by slug and templates by code. Only spreadsheet
 * columns are overwritten; curated AI config (systemPrompt etc.) is preserved.
 */
export async function importTemplates(db: Database, rows: TemplateRow[]): Promise<ImportSummary> {
  const summary = summarize(rows);

  await db.transaction(async (tx) => {
    const groups = await tx
      .insert(sectorGroups)
      .values(SECTOR_GROUPS.map((g, i) => ({ ...g, sortOrder: i })))
      .onConflictDoUpdate({
        target: sectorGroups.slug,
        set: {
          nameTr: sql`excluded.name_tr`,
          nameEn: sql`excluded.name_en`,
          description: sql`excluded.description`,
          sortOrder: sql`excluded.sort_order`,
        },
      })
      .returning({ id: sectorGroups.id, slug: sectorGroups.slug });
    const groupIds = new Map(groups.map((g) => [g.slug, g.id]));

    await tx
      .insert(sectorTemplates)
      .values(
        rows.map((row) => {
          const groupId = groupIds.get(resolveSectorGroup(row.sector).slug);
          if (!groupId) throw new Error(`Missing sector group for "${row.sector}"`);
          return { ...row, sectorGroupId: groupId };
        }),
      )
      .onConflictDoUpdate({
        target: sectorTemplates.code,
        set: {
          engine: sql`excluded.engine`,
          sectorGroupId: sql`excluded.sector_group_id`,
          sector: sql`excluded.sector`,
          name: sql`excluded.name`,
          painPoint: sql`excluded.pain_point`,
          aiAction: sql`excluded.ai_action`,
          trialWin: sql`excluded.trial_win`,
          kpi: sql`excluded.kpi`,
          priceTier: sql`excluded.price_tier`,
          difficulty: sql`excluded.difficulty`,
          complianceNotes: sql`excluded.compliance_notes`,
          updatedAt: sql`now()`,
        },
      });
  });

  return summary;
}
