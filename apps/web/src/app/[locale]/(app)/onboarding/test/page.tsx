import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
import { loadTestChat } from "@/lib/setup-data";
import { TestChat } from "./test-chat";

export default function TestChatPage() {
  return (
    <Suspense>
      <TestStep />
    </Suspense>
  );
}

async function TestStep() {
  const t = await getTranslations("TestChat");
  const { tenant } = await requireWizardStep("test");
  return (
    <WizardShell step="test" title={t("title")} description={t("description")}>
      <TestChat initial={await loadTestChat(tenant)} showContinue />
    </WizardShell>
  );
}
