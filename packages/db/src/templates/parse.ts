import { PRICE_TIER_FROM_TR } from "@ai-asistan/shared";
import type { CellValue, Workbook, Worksheet } from "exceljs";
import { z } from "zod";

export const SHEET_NAME = "100 Fikir";
export const HEADER_ROW = 4;
export const FIRST_DATA_ROW = 5;

/** Expected headers (A..K). Matched by prefix so explanatory suffixes are allowed. */
export const EXPECTED_HEADERS = [
  "#",
  "Ürün motoru",
  "Sektör",
  "Ürün / hizmet",
  "Müşterinin derdi",
  "AI ne yapar",
  "1 haftalık havuç",
  "Ölçülecek metrik",
  "Fiyat seviyesi",
  "Zorluk (1-5)",
  "Yasal / dikkat",
] as const;

export function cellText(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if ("richText" in value)
    return value.richText
      .map((r) => r.text)
      .join("")
      .trim();
  if ("text" in value && typeof value.text === "string") return value.text.trim();
  if ("result" in value) return cellText(value.result as CellValue);
  return "";
}

/** "1. AI Mesaj Asistanı" -> 1 */
export function parseEngine(text: string): number {
  const match = /^\s*([1-7])\s*[.)]/.exec(text);
  if (!match?.[1]) throw new Error(`Cannot parse engine number from "${text}"`);
  return Number(match[1]);
}

const nonEmpty = z.string().trim().min(1);

export const templateRowSchema = z.object({
  code: z.coerce.number().int().positive(),
  engine: z.number().int().min(1).max(7),
  sector: nonEmpty,
  name: nonEmpty,
  painPoint: nonEmpty,
  aiAction: nonEmpty,
  trialWin: nonEmpty,
  kpi: nonEmpty,
  priceTier: z.enum(["low", "medium", "high"]),
  difficulty: z.coerce.number().int().min(1).max(5),
  complianceNotes: nonEmpty,
});

export type TemplateRow = z.infer<typeof templateRowSchema>;

export function assertHeaders(sheet: Worksheet): void {
  const row = sheet.getRow(HEADER_ROW);
  const mismatches = EXPECTED_HEADERS.flatMap((expected, i) => {
    const actual = cellText(row.getCell(i + 1).value);
    return actual.startsWith(expected) ? [] : [`column ${i + 1}: expected "${expected}", got "${actual}"`];
  });
  if (mismatches.length) {
    throw new Error(`Unexpected header row in "${sheet.name}":\n  ${mismatches.join("\n  ")}`);
  }
}

export function parseTemplateRows(workbook: Workbook): TemplateRow[] {
  const sheet = workbook.getWorksheet(SHEET_NAME);
  if (!sheet) throw new Error(`Sheet "${SHEET_NAME}" not found`);
  assertHeaders(sheet);

  const rows: TemplateRow[] = [];
  const errors: string[] = [];
  for (let r = FIRST_DATA_ROW; r <= sheet.rowCount; r++) {
    const cells = Array.from({ length: EXPECTED_HEADERS.length }, (_, i) =>
      cellText(sheet.getRow(r).getCell(i + 1).value),
    );
    if (cells.every((c) => c === "")) continue;

    const [
      code,
      engine,
      sector,
      name,
      painPoint,
      aiAction,
      trialWin,
      kpi,
      priceTier,
      difficulty,
      complianceNotes,
    ] = cells as [string, string, string, string, string, string, string, string, string, string, string];
    try {
      rows.push(
        templateRowSchema.parse({
          code,
          engine: parseEngine(engine),
          sector,
          name,
          painPoint,
          aiAction,
          trialWin,
          kpi,
          priceTier: PRICE_TIER_FROM_TR[priceTier],
          difficulty,
          complianceNotes,
        }),
      );
    } catch (err) {
      errors.push(`row ${r}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (errors.length) throw new Error(`Invalid rows in "${SHEET_NAME}":\n${errors.join("\n")}`);

  const codes = new Set(rows.map((r) => r.code));
  if (codes.size !== rows.length) throw new Error("Duplicate codes in template sheet");
  return rows;
}
