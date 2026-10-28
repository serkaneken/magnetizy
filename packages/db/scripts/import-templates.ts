import { fileURLToPath } from "node:url";
import { createDb } from "../src/client";
import { importTemplates, readTemplatesFile } from "../src/templates/import";

const DEFAULT_PATH = fileURLToPath(new URL("../../../docs/AI_Hizmet_Fikirleri.xlsx", import.meta.url));

const url = process.env.DATABASE_URL_MIGRATE;
if (!url) throw new Error("DATABASE_URL_MIGRATE is not set");
const path = process.argv[2] ?? DEFAULT_PATH;

const { db, pool } = createDb(url);
try {
  const rows = await readTemplatesFile(path);
  const summary = await importTemplates(db, rows);

  console.info(`Imported ${summary.total} sector templates from ${path}`);
  console.info("By engine:", summary.byEngine);
  console.info("By group:", summary.byGroup);
  if (summary.unmatchedSectors.length) {
    console.warn(
      `⚠ ${summary.unmatchedSectors.length} sector(s) fell back to "diger" - add them to seed/sector-groups.ts:`,
    );
    for (const s of summary.unmatchedSectors) console.warn(`  - ${s}`);
  } else {
    console.info('No sectors fell back to "diger".');
  }
} finally {
  await pool.end();
}
