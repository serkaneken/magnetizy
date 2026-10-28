import ExcelJS from "exceljs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { SECTOR_GROUPS, SECTOR_TO_GROUP, resolveSectorGroup } from "../seed/sector-groups";
import { readTemplatesFile, summarize } from "../src/templates/import";
import { EXPECTED_HEADERS, parseEngine, parseTemplateRows, type TemplateRow } from "../src/templates/parse";

const XLSX = fileURLToPath(new URL("../../../docs/AI_Hizmet_Fikirleri.xlsx", import.meta.url));

describe("parseEngine", () => {
  it("extracts the engine number", () => {
    expect(parseEngine("1. AI Mesaj Asistanı")).toBe(1);
    expect(parseEngine(" 7. Otomatik Aksiyon")).toBe(7);
  });

  it("rejects text without a valid engine number", () => {
    expect(() => parseEngine("AI Mesaj Asistanı")).toThrow();
    expect(() => parseEngine("8. Bilinmeyen")).toThrow();
  });
});

describe("parseTemplateRows (docs/AI_Hizmet_Fikirleri.xlsx)", () => {
  let rows: TemplateRow[];
  beforeAll(async () => {
    rows = await readTemplatesFile(XLSX);
  });

  it("reads exactly 100 templates with unique codes 1..100", () => {
    expect(rows).toHaveLength(100);
    expect(rows.map((r) => r.code).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 100 }, (_, i) => i + 1),
    );
  });

  it("matches the expected engine distribution 26/10/13/17/10/12/12", () => {
    expect(summarize(rows).byEngine).toEqual({ 1: 26, 2: 10, 3: 13, 4: 17, 5: 10, 6: 12, 7: 12 });
  });

  it("maps Turkish price tiers", () => {
    expect(new Set(rows.map((r) => r.priceTier))).toEqual(new Set(["low", "medium", "high"]));
  });

  it("reports sectors that fall back to the 'diger' group", () => {
    const { unmatchedSectors, byGroup } = summarize(rows);
    console.info(`'diger' fallback: ${unmatchedSectors.length} -> ${unmatchedSectors.join(", ")}`);
    expect(unmatchedSectors.sort()).toEqual(["Hizmet işletmeleri", "YouTuber / podcast"]);
    expect(byGroup.diger).toBe(2);
  });

  it("parses the first row field by field", () => {
    expect(rows.find((r) => r.code === 1)).toMatchObject({
      engine: 1,
      sector: "Oto servis",
      name: "Servis durumu WhatsApp asistanı",
      priceTier: "medium",
      difficulty: 2,
    });
  });
});

describe("sector group mapping", () => {
  it("only maps to defined group slugs", () => {
    const slugs = new Set(SECTOR_GROUPS.map((g) => g.slug));
    expect(Object.values(SECTOR_TO_GROUP).filter((s) => !slugs.has(s))).toEqual([]);
  });

  it("ignores case and extra whitespace", () => {
    expect(resolveSectorGroup("  kuaför /  berber ")).toEqual({ slug: "guzellik-bakim", matched: true });
    expect(resolveSectorGroup("Uzay turizmi")).toEqual({ slug: "diger", matched: false });
  });
});

describe("header validation", () => {
  function workbookWith(headers: string[]): ExcelJS.Workbook {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("100 Fikir");
    ws.getRow(4).values = headers;
    return wb;
  }

  it("throws when a column header is wrong", () => {
    const headers = [...EXPECTED_HEADERS] as string[];
    headers[2] = "Sector";
    expect(() => parseTemplateRows(workbookWith(headers))).toThrow(/column 3/);
  });

  it("throws when a data row is invalid", () => {
    const wb = workbookWith([...EXPECTED_HEADERS]);
    wb.getWorksheet("100 Fikir")!.getRow(5).values = [
      1,
      "1. AI Mesaj Asistanı",
      "Oto servis",
      "x",
      "x",
      "x",
      "x",
      "x",
      "Bedava",
      2,
      "x",
    ];
    expect(() => parseTemplateRows(wb)).toThrow(/row 5/);
  });
});
