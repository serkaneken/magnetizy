import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
import { appUrl, loadWebchatKey } from "@/lib/setup-data";
import { ChannelSetup } from "./channel-setup";

export default function ChannelPage() {
  return (
    <Suspense>
      <ChannelStep />
    </Suspense>
  );
}

async function ChannelStep() {
  const t = await getTranslations("Channel");
  const { tenant } = await requireWizardStep("channel");
  return (
    <WizardShell step="channel" title={t("title")} description={t("description")}>
      <ChannelSetup
        appUrl={appUrl()}
        locale={await getLocale()}
        chatKey={await loadWebchatKey(tenant)}
        showDone
      />
    </WizardShell>
  );
}
