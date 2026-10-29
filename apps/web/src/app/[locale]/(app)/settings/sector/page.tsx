import { getLocale } from "next-intl/server";
import { Suspense } from "react";
import { SettingsShell } from "@/components/settings-shell";
import { loadSectorChoices } from "@/lib/setup-data";
import { requireOrganizationManager } from "@/lib/session";
import { SectorForm } from "../../onboarding/sector/sector-form";

export default function SectorSettingsPage() {
  return (
    <Suspense>
      <SectorSettings />
    </Suspense>
  );
}

async function SectorSettings() {
  const { tenant } = await requireOrganizationManager();
  const { groups, selectedTemplateId } = await loadSectorChoices(tenant, await getLocale());
  return (
    <SettingsShell tab="sector">
      <SectorForm groups={groups} selectedTemplateId={selectedTemplateId} mode="settings" />
    </SettingsShell>
  );
}
