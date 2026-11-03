import { getDb, withTenant } from "@ai-asistan/db";
import { businessProfiles, sectorTemplates } from "@ai-asistan/db/schema";
import { profileForSector } from "@ai-asistan/engines/growth/sleeping";
import { eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SleepingReport } from "@/components/sleeping-report";
import { requireOrganization } from "@/lib/session";

export default function WinBackPage() {
  return (
    <Suspense>
      <WinBack />
    </Suspense>
  );
}

/** The owner's own sleeping-customer report, from the list their system exports. */
async function WinBack() {
  const t = await getTranslations("Sleeping");
  const { tenant } = await requireOrganization();
  const profile = await withTenant(tenant, async (db) => (await db.select(businessProfiles))[0] ?? null);
  const [template] = profile?.sectorTemplateId
    ? await getDb()
        .select({ sector: sectorTemplates.sector })
        .from(sectorTemplates)
        .where(eq(sectorTemplates.id, profile.sectorTemplateId))
    : [];
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <SleepingReport defaultProfile={profileForSector(template?.sector)} />
    </div>
  );
}
