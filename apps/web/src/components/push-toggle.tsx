"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { removePushAction, savePushAction } from "@/lib/push-actions";

type State = "checking" | "off" | "on" | "denied" | "ios-install" | "unsupported" | "failed";

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function isIosBrowserTab(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installed = window.matchMedia("(display-mode: standalone)").matches;
  return ios && !installed;
}

/** "Tell me on my phone when a request comes in": one tap, per device. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const t = useTranslations("Push");
  const locale = useLocale();
  const [state, setState] = useState<State>("checking");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    async function check(): Promise<State> {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        // iPhone supports push only for a panel added to the home screen
        return /iPhone|iPad|iPod/.test(navigator.userAgent) ? "ios-install" : "unsupported";
      }
      if (isIosBrowserTab()) return "ios-install";
      if (Notification.permission === "denied") return "denied";
      const registration = await navigator.serviceWorker.getRegistration("/sw.js");
      const subscription = await registration?.pushManager.getSubscription();
      return subscription ? "on" : "off";
    }
    check()
      .then((s) => !cancelled && setState(s))
      .catch(() => !cancelled && setState("unsupported"));
    return () => {
      cancelled = true;
    };
  }, []);

  function enable() {
    startTransition(async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          return;
        }
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(publicKey),
        });
        const saved = await savePushAction(locale, subscription.toJSON());
        setState(saved.ok ? "on" : "failed");
      } catch {
        setState("failed");
      }
    });
  }

  function disable() {
    startTransition(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/sw.js");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await removePushAction(locale, subscription.endpoint);
        await subscription.unsubscribe();
      }
      setState("off");
    });
  }

  if (state === "checking" || state === "unsupported") return null;

  if (state === "on") {
    return (
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-testid="push-on">
        🔔 {t("on")}
        <button type="button" onClick={disable} disabled={pending} className="underline underline-offset-4">
          {t("turnOff")}
        </button>
      </p>
    );
  }

  return (
    <section
      className="grid gap-2 rounded-2xl bg-brand/5 p-4 ring-1 ring-brand/30 sm:grid-cols-[1fr_auto] sm:items-center"
      data-testid="push-toggle"
    >
      <div className="grid gap-0.5">
        <p className="font-medium">📲 {t("title")}</p>
        <p className="text-sm text-muted-foreground">
          {state === "ios-install" ? t("iosInstall") : state === "denied" ? t("denied") : t("hint")}
        </p>
        {state === "failed" && (
          <p role="alert" className="text-sm text-destructive">
            {t("failed")}
          </p>
        )}
      </div>
      {(state === "off" || state === "failed") && (
        <Button onClick={enable} disabled={pending} className="justify-self-start">
          {t("enable")}
        </Button>
      )}
    </section>
  );
}
