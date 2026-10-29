import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
import { loadBusinessDetails } from "@/lib/setup-data";
import { DetailsForm } from "./details-form";

export default function DetailsPage() {
  return (
    <Suspense>
      <DetailsStep />
    </Suspense>
  );
}

async function DetailsStep() {
  const t = await getTranslations("Wizard");
  const { tenant } = await requireWizardStep("details");
  return (
    <WizardShell step="details" title={t("detailsTitle")} description={t("detailsDescription")}>
      <DetailsForm initial={await loadBusinessDetails(tenant)} mode="wizard" />
    </WizardShell>
  );
}
