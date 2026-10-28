"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { searchPlacesAction, trackPlaceAction, type PlaceSearchResult } from "./actions";

export interface SectorOption {
  templateId: string;
  label: string;
  group: string;
  sector: string;
}

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function SectorSelect({
  sectors,
  id,
  name,
  value,
  onChange,
  defaultValue,
}: {
  sectors: SectorOption[];
  id: string;
  name?: string;
  value?: string;
  onChange?: (value: string) => void;
  defaultValue?: string;
}) {
  const groups = [...new Set(sectors.map((s) => s.group))];
  return (
    <select
      id={id}
      name={name}
      value={value}
      defaultValue={defaultValue}
      onChange={(e) => onChange?.(e.target.value)}
      className={selectClass}
      required
    >
      {groups.map((group) => (
        <optgroup key={group} label={group}>
          {sectors
            .filter((s) => s.group === group)
            .map((s) => (
              <option key={s.templateId} value={s.templateId}>
                {s.label}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

export function PlaceSearch({
  sectors,
  initialTemplateId,
}: {
  sectors: SectorOption[];
  initialTemplateId: string;
}) {
  const t = useTranslations("Admin.prospects");
  const locale = useLocale();
  const [templateId, setTemplateId] = useState(initialTemplateId);
  const [area, setArea] = useState("");
  const [result, setResult] = useState<PlaceSearchResult | null>(null);
  const [pending, startTransition] = useTransition();

  const sector = sectors.find((s) => s.templateId === templateId);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!sector) return;
    // Google searches by the plain sector name ("Kuaför / berber"), not the product name
    startTransition(async () => setResult(await searchPlacesAction(locale, { sector: sector.sector, area })));
  }

  function track(placeId: string) {
    if (!result || !("results" in result)) return;
    const place = result.results.find((r) => r.placeId === placeId);
    if (!place) return;
    startTransition(async () => {
      await trackPlaceAction(locale, { sectorTemplateId: templateId, area, place });
      setResult({
        results: result.results.map((r) => (r.placeId === placeId ? { ...r, tracked: true } : r)),
      });
    });
  }

  return (
    <section className="grid gap-4 rounded-xl p-4 ring-1 ring-foreground/10">
      <h2 className="font-medium">{t("searchTitle")}</h2>
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="search-sector">{t("sector")}</Label>
          <SectorSelect sectors={sectors} id="search-sector" value={templateId} onChange={setTemplateId} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="search-area">{t("area")}</Label>
          <Input
            id="search-area"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            placeholder={t("areaPlaceholder")}
            minLength={2}
            maxLength={120}
            required
          />
        </div>
        <Button type="submit" disabled={pending}>
          {t("search")}
        </Button>
      </form>

      {result && "error" in result && result.error !== "invalid" && (
        <p role="status" className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          {t(result.error === "not_configured" ? "notConfigured" : "requestFailed")}
        </p>
      )}
      {result && "results" in result && result.results.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("noResults")}</p>
      )}
      {result && "results" in result && result.results.length > 0 && (
        <>
          <ul className="grid gap-2">
            {result.results.map((r) => (
              <li
                key={r.placeId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 ring-1 ring-foreground/10"
              >
                <div className="min-w-0">
                  <p className="font-medium">{r.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[
                      r.address,
                      r.phone,
                      r.rating !== null && t("rating", { rating: r.rating, count: r.ratingCount ?? 0 }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {r.tracked ? (
                  <span className="text-xs text-muted-foreground">{t("tracked")}</span>
                ) : (
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => track(r.placeId)}>
                    {t("track")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t("googleNote")}</p>
        </>
      )}
    </section>
  );
}
