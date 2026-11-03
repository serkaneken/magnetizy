"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { sendSummaryNowAction } from "./actions";

export function SendNow() {
  const t = useTranslations("Summary");
  const locale = useLocale();
  const [state, setState] = useState<"idle" | "sent" | "no_device" | "not_configured">("idle");
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await sendSummaryNowAction(locale);
            setState("ok" in result ? "sent" : result.error);
          })
        }
      >
        📲 {t("sendNow")}
      </Button>
      {state !== "idle" && (
        <span role="status" className="text-xs text-muted-foreground">
          {t(state === "sent" ? "sent" : state === "no_device" ? "noDevice" : "sendFailed")}
        </span>
      )}
    </div>
  );
}
