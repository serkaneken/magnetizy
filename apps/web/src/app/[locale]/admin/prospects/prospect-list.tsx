"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { deleteProspectAction, setProspectStatusAction } from "./actions";

const STATUSES = ["reached", "trial", "paid", "lost"] as const;

export interface ProspectView {
  id: string;
  businessName: string;
  sector: string;
  sectorTemplateId: string | null;
  area: string;
  publicPhone: string | null;
  website: string | null;
  status: (typeof STATUSES)[number];
}

export function ProspectList({ prospects }: { prospects: ProspectView[] }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const [pending, startTransition] = useTransition();

  return (
    <section className="grid gap-3">
      <h2 className="font-medium">{t("prospects.listTitle")}</h2>
      {prospects.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("prospects.empty")}</p>
      ) : (
        <ul className="grid gap-2">
          {prospects.map((p) => (
            <li
              key={p.id}
              data-testid="prospect"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-3 ring-1 ring-foreground/10"
            >
              <div className="min-w-0">
                <p className="font-medium">{p.businessName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[p.sector, p.area, p.publicPhone].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex items-center gap-3">
                {p.sectorTemplateId && (
                  <Link
                    href={`/admin/visit-card/${p.sectorTemplateId}?prospect=${p.id}`}
                    className="text-sm text-primary underline-offset-4 hover:underline"
                  >
                    {t("openCard")}
                  </Link>
                )}
                <select
                  aria-label={`${p.businessName}: ${t("columns.status")}`}
                  value={p.status}
                  disabled={pending}
                  onChange={(e) =>
                    startTransition(() => setProspectStatusAction(locale, p.id, e.target.value))
                  }
                  className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`prospects.statuses.${s}`)}
                    </option>
                  ))}
                </select>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    if (!window.confirm(t("prospects.confirmDelete", { business: p.businessName }))) return;
                    startTransition(() => deleteProspectAction(locale, p.id));
                  }}
                >
                  {t("prospects.delete")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
