"use client";

import type { SelectableSector } from "@ai-asistan/engines/onboarding";
import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { chooseSectorAction, type FormMode } from "../actions";

export function SectorForm({
  groups,
  selectedTemplateId,
  mode,
}: {
  groups: { slug: string; name: string; sectors: SelectableSector[] }[];
  selectedTemplateId: string | null;
  mode: FormMode;
}) {
  const t = useTranslations("Wizard");
  const ts = useTranslations("Settings");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(chooseSectorAction.bind(null, locale, mode), null);

  return (
    <form action={formAction} className="grid gap-6">
      {state && "error" in state && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}`)}
        </p>
      )}
      {state && "saved" in state && (
        <p role="status" className="text-sm text-brand">
          ✓ {ts("saved")}
        </p>
      )}
      {groups.map((group) => (
        <section key={group.slug} aria-labelledby={`group-${group.slug}`} className="grid gap-2">
          <h2 id={`group-${group.slug}`} className="text-sm font-medium text-muted-foreground">
            {group.name}
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {group.sectors.map((s) => {
              const selected = s.templateId === selectedTemplateId;
              return (
                // The clicked button's name/value is submitted with the form
                <button
                  key={s.templateId}
                  type="submit"
                  name="templateId"
                  value={s.templateId}
                  disabled={pending}
                  aria-pressed={selected}
                  className={cn(
                    "grid gap-1 rounded-xl p-3 text-left ring-1 ring-foreground/10 transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-60",
                    selected && "bg-muted ring-2 ring-primary",
                  )}
                >
                  <span className="flex items-center justify-between gap-2 font-medium">
                    {s.sector}
                    {selected && <span className="text-xs font-normal text-primary">{t("selected")}</span>}
                  </span>
                  <span className="text-sm text-muted-foreground">{s.name}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </form>
  );
}
