"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { claimAction, openClaimedAction } from "./actions";

/** Takes the demo over, or for a link already used by this owner, opens their business. */
export function ClaimButton({ token, mode = "claim" }: { token: string; mode?: "claim" | "open" }) {
  const t = useTranslations("Claim");
  const locale = useLocale();
  const [failed, setFailed] = useState<"invalid" | "founder" | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="grid gap-2">
      <Button
        size="lg"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            // On success the action redirects to the dashboard
            const result = await (mode === "claim" ? claimAction : openClaimedAction)(locale, token);
            if (result?.error) setFailed(result.error);
          })
        }
      >
        {t(mode === "claim" ? "claim" : "openPanel")}
      </Button>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t(failed === "founder" ? "founderShort" : "invalid")}
        </p>
      )}
    </div>
  );
}
