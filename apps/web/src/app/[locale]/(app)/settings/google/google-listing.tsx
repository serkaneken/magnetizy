"use client";

import type { PlaceResult } from "@ai-asistan/engines/founder";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { connectListingAction, findListingAction, type GoogleError } from "./actions";

const ERRORS = {
  not_configured: "googleNotConfigured",
  request_failed: "googleFailed",
  not_found: "googleNotFound",
  invalid: "googleNotFound",
} as const satisfies Record<GoogleError, string>;

export function GoogleListing({
  connectedName,
  defaultName,
  defaultArea,
}: {
  connectedName: string | null;
  defaultName: string;
  defaultArea: string;
}) {
  const t = useTranslations("Settings");
  const ta = useTranslations("Admin.assessment");
  const locale = useLocale();
  const [name, setName] = useState(defaultName);
  const [area, setArea] = useState(defaultArea);
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [error, setError] = useState<GoogleError | null>(null);
  const [pending, startTransition] = useTransition();

  function onSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const r = await findListingAction(locale, { sector: name, area });
      if ("error" in r) setError(r.error);
      else setResults(r.results);
    });
  }

  function connect(placeId: string | null) {
    setError(null);
    startTransition(async () => {
      const r = await connectListingAction(locale, placeId);
      if ("error" in r) setError(r.error);
      else setResults(null);
    });
  }

  return (
    <section className="grid gap-4">
      <div>
        <h2 className="font-medium">{t("googleTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("googleHint")}</p>
      </div>
      {connectedName && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand/10 p-3 text-sm">
          <span className="font-medium">✓ {t("googleConnected", { name: connectedName })}</span>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => connect(null)}>
            {t("googleRefresh")}
          </Button>
        </div>
      )}
      <form onSubmit={onSearch} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="google-name">{t("googleQuery")}</Label>
          <Input
            id="google-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            minLength={2}
            required
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="google-area">{ta("googleCompetitors")}</Label>
          <Input
            id="google-area"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            minLength={2}
            required
          />
        </div>
        <Button type="submit" disabled={pending}>
          {t("googleSearch")}
        </Button>
      </form>
      {error && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {ta(ERRORS[error])}
        </p>
      )}
      {results && results.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("googleNoResults")}</p>
      )}
      {results && results.length > 0 && (
        <ul className="grid gap-2">
          {results.map((r) => (
            <li
              key={r.placeId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 ring-1 ring-foreground/10"
            >
              <span className="min-w-0">
                <span className="block font-medium">{r.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[r.address, r.rating !== null ? `${r.rating} ★ (${r.ratingCount ?? 0})` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Button size="sm" disabled={pending} onClick={() => connect(r.placeId)}>
                {t("googleThisIsMe")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
