import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
import { loadSectorChoices } from "@/lib/setup-data";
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
  const { tenant } = await requireWizardStep("sector");
  const { groups, selectedTemplateId } = await loadSectorChoices(tenant, await getLocale());
  return (
    <WizardShell step="sector" title={t("sectorTitle")} description={t("sectorDescription")}>
      <SectorForm groups={groups} selectedTemplateId={selectedTemplateId} mode="wizard" />
    </WizardShell>
  );
}
