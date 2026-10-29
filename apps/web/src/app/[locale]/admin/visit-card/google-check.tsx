"use client";

import type { GoogleAudit, GoogleProfile } from "@ai-asistan/engines/growth";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { checkProspectGoogleAction, type GoogleCheckResult } from "./actions";

const ERRORS = {
  not_configured: "googleNotConfigured",
  request_failed: "googleFailed",
  not_found: "googleNotFound",
  no_area: "googleNoArea",
} as const;

/** Google rating and reviews next to nearby competitors: the "get found" evidence for the visit. */
export function GoogleCheck({
  prospectId,
  profile,
  audit,
}: {
  prospectId: string;
  profile: GoogleProfile | null;
  audit: GoogleAudit | null;
}) {
  const t = useTranslations("Admin.assessment");
  const locale = useLocale();
  const [result, setResult] = useState<GoogleCheckResult | null>(null);
  const [pending, startTransition] = useTransition();
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });

  return (
    <section className="grid gap-3" data-testid="google-check">
      <div>
        <h3 className="font-medium">{t("googleTitle")}</h3>
        <p className="text-sm text-muted-foreground">{t("googleHint")}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        className="justify-self-start"
        onClick={() =>
          startTransition(async () => setResult(await checkProspectGoogleAction(locale, prospectId)))
        }
      >
        {profile ? t("googleRefresh") : t("googleCheck")}
      </Button>
      {result && "error" in result && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {t(ERRORS[result.error])}
        </p>
      )}
      {profile && audit && (
        <div className="grid gap-2 text-sm">
          <p className="font-medium">
            {profile.rating === null
              ? t("googleNoRating")
              : t("googleSummary", {
                  rating: profile.rating,
                  reviews: profile.reviewCount ?? 0,
                  rank: audit.ratingRank ?? "–",
                  total: audit.totalCompared,
                })}
          </p>
          {profile.competitors.length > 0 && (
            <div>
              <p className="text-xs text-muted-foreground">{t("googleCompetitors")}</p>
              <ul className="grid gap-0.5">
                {profile.competitors.map((c) => (
                  <li key={c.name} className="flex justify-between gap-2">
                    <span className="truncate">{c.name}</span>
                    <span className="shrink-0 tabular-nums">
                      {c.rating ?? "–"} ★ · {c.reviewCount ?? 0}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {t("googleFetched", { date: date.format(new Date(profile.fetchedAt)) })}
          </p>
        </div>
      )}
    </section>
  );
}
