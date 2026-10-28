import { withTenant } from "@ai-asistan/db";
import { getWebchatConnection } from "@ai-asistan/engines/messaging";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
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
  const locale = await getLocale();
  const { tenant } = await requireWizardStep("channel");
  const connection = await withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    return location ? getWebchatConnection(db, location.id) : null;
  });
  // Links and the snippet point at this deployment; APP_URL is the public origin
  const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

  return (
    <WizardShell step="channel" title={t("title")} description={t("description")}>
      <ChannelSetup appUrl={appUrl} locale={locale} chatKey={connection?.externalId ?? null} />
    </WizardShell>
  );
}
