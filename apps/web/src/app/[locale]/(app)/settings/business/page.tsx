import { Suspense } from "react";
import { SettingsShell } from "@/components/settings-shell";
import { loadBusinessDetails } from "@/lib/setup-data";
import { requireOrganizationManager } from "@/lib/session";
import { DetailsForm } from "../../onboarding/details/details-form";

export default function BusinessSettingsPage() {
  return (
    <Suspense>
      <BusinessSettings />
    </Suspense>
  );
}

async function BusinessSettings() {
  const { tenant } = await requireOrganizationManager();
  return (
    <SettingsShell tab="business">
      <DetailsForm initial={await loadBusinessDetails(tenant)} mode="settings" />
    </SettingsShell>
  );
}
