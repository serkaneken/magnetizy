"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";
import { removePushAction } from "@/lib/push-actions";

/**
 * A signed-out device must stop showing customer names: drop its notification subscription
 * while the session still exists to authorise that. Never blocks signing out.
 */
async function forgetThisDevice(locale: string): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/sw.js");
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    await removePushAction(locale, subscription.endpoint);
    await subscription.unsubscribe();
  } catch {
    // Signing out matters more than tidying up
  }
}

export function SignOutButton({ label, stay = false }: { label?: string; stay?: boolean }) {
  const t = useTranslations("Common");
  const router = useRouter();
  const locale = useLocale();
  return (
    <Button
      variant={stay ? "outline" : "ghost"}
      size="sm"
      onClick={async () => {
        await forgetThisDevice(locale);
        await authClient.signOut();
        // "stay": show the same page signed out (e.g. a handover link meant for someone else)
        if (stay) router.refresh();
        else router.push("/");
      }}
    >
      {label ?? t("signOut")}
    </Button>
  );
}
