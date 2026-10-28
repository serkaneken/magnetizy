import { getDb } from "@ai-asistan/db";
import { loadShowcase, type Showcase } from "@ai-asistan/engines/catalog";
import { cacheLife } from "next/cache";

/** The public catalog changes only on spreadsheet re-import; cache it instead of hitting the DB per visit. */
export async function getShowcase(): Promise<Showcase> {
  "use cache";
  cacheLife("hours");
  try {
    return await loadShowcase(getDb());
  } catch (e) {
    // The landing page must render even if the database is briefly unavailable
    console.error("[landing] showcase unavailable", e);
    return { ideas: 0, engines: 0, groups: [] };
  }
}
