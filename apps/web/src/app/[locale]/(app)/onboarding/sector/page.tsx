import { getDb, withTenant } from "@ai-asistan/db";
import { getBusinessProfile, listSelectableSectors } from "@ai-asistan/engines/onboarding";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
import { SectorForm } from "./sector-form";

export default function SectorPage() {
  return (
    <Suspense>
      <SectorStep />
    </Suspense>
  );
}

async function SectorStep() {
  const t = await getTranslations("Wizard");
  const locale = await getLocale();
  const { tenant } = await requireWizardStep("sector");
  // Sector templates are a global catalog, readable without a tenant context
  const [groups, profile] = await Promise.all([
    listSelectableSectors(getDb()),
    withTenant(tenant, (db) => getBusinessProfile(db)),
  ]);

  return (
    <WizardShell step="sector" title={t("sectorTitle")} description={t("sectorDescription")}>
      <SectorForm
        groups={groups.map((g) => ({
          slug: g.slug,
          name: locale === "en" ? g.nameEn : g.nameTr,
          sectors: g.sectors,
        }))}
        selectedTemplateId={profile?.sectorTemplateId ?? null}
      />
    </WizardShell>
  );
}
