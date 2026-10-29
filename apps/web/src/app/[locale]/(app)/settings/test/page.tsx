import { Suspense } from "react";
import { SettingsShell } from "@/components/settings-shell";
import { loadTestChat } from "@/lib/setup-data";
import { requireOrganizationManager } from "@/lib/session";
import { TestChat } from "../../onboarding/test/test-chat";

export default function TestSettingsPage() {
  return (
    <Suspense>
      <TestSettings />
    </Suspense>
  );
}

async function TestSettings() {
  const { tenant } = await requireOrganizationManager();
  return (
    <SettingsShell tab="test">
      <TestChat initial={await loadTestChat(tenant)} />
    </SettingsShell>
  );
}
