import { getLocale } from "next-intl/server";
import { Suspense } from "react";
import { SettingsShell } from "@/components/settings-shell";
import { appUrl, loadWebchatKey, loadWhatsAppNumber } from "@/lib/setup-data";
import { requireOrganizationManager } from "@/lib/session";
import { ChannelSetup } from "../../onboarding/channel/channel-setup";
import { WhatsAppConnect } from "./whatsapp-connect";

export default function ChannelSettingsPage() {
  return (
    <Suspense>
      <ChannelSettings />
    </Suspense>
  );
}

async function ChannelSettings() {
  const { tenant } = await requireOrganizationManager();
  return (
    <SettingsShell tab="channel">
      <WhatsAppConnect connectedNumber={await loadWhatsAppNumber(tenant)} />
      <ChannelSetup appUrl={appUrl()} locale={await getLocale()} chatKey={await loadWebchatKey(tenant)} />
    </SettingsShell>
  );
}
