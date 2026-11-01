"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { claimAction } from "./actions";

export function ClaimButton({ token }: { token: string }) {
  const t = useTranslations("Claim");
  const locale = useLocale();
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid gap-2">
      <Button
        size="lg"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            // On success the action redirects to the dashboard
            const result = await claimAction(locale, token);
            if (result?.error) setFailed(true);
          })
        }
      >
        {t("claim")}
      </Button>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("invalid")}
        </p>
      )}
    </div>
  );
}
