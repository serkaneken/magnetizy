import { withTenant } from "@ai-asistan/db";
import {
  formatPrice,
  getReferralProgram,
  listReferrals,
  referralResults,
} from "@ai-asistan/engines/messaging";
import { cn } from "cn";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { requireOrganization } from "@/lib/session";
import { ProgramForm } from "./program-form";

export default function ReferralsPage() {
  return (
    <Suspense>
      <Referrals />
    </Suspense>
  );
}

const RESULTS_DAYS = 30;

const STATUS_STYLE = {
  pending: "bg-muted text-muted-foreground",
  earned: "bg-brand/15 text-brand",
  used: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
} as const;

/**
 * "Bring a friend": the program's two rewards, what it brought this month, and who brought whom.
 * Customers get their link with every confirmation; nothing here needs to be shared by hand.
 */
async function Referrals() {
  const t = await getTranslations("Referrals");
  const locale = await getLocale();
  const { tenant } = await requireOrganization();
  const now = new Date();
  const { program, results, items } = await withTenant(tenant, async (db) => ({
    program: await getReferralProgram(db),
    results: await referralResults(db, new Date(now.getTime() - RESULTS_DAYS * 86_400_000)),
    items: await listReferrals(db),
  }));
  const date = new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", {
    day: "numeric",
    month: "long",
  });

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>

      {results.customers > 0 && (
        <section
          className="grid gap-1 rounded-2xl bg-brand p-5 text-brand-foreground"
          data-testid="referral-results"
        >
          <p className="text-lg font-medium">
            💰{" "}
            {t("results", {
              days: RESULTS_DAYS,
              count: results.customers,
              value: formatPrice(results.valueMinor, "TRY"),
            })}
          </p>
          {results.top && (
            <p className="text-sm opacity-90">
              {t("top", { name: results.top.name, count: results.top.count })}
            </p>
          )}
        </section>
      )}

      <section className="grid gap-4 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">{t("programTitle")}</h2>
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-xs font-medium",
              program
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : "bg-muted text-muted-foreground",
            )}
            data-testid="referral-state"
          >
            {program ? t("on") : t("off")}
          </span>
        </div>
        <ProgramForm initial={program} canEdit={tenant.locationScope === "all"} />
      </section>

      <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
        <h2 className="font-medium">{t("howTitle")}</h2>
        <ol className="grid gap-2 text-sm sm:grid-cols-3">
          {(["one", "two", "three"] as const).map((step, i) => (
            <li key={step} className="grid gap-1 rounded-xl bg-muted/60 p-3">
              <span className="text-xs font-medium text-brand">{i + 1}</span>
              <span>{t(`how.${step}`)}</span>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">{t("rules")}</p>
      </section>

      {items.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-medium">
            {t("listTitle")}
            {results.waiting > 0 && (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {t("waiting", { count: results.waiting })}
              </span>
            )}
          </h2>
          <ul className="divide-y overflow-hidden rounded-2xl bg-background ring-1 ring-foreground/10">
            {items.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                data-testid="referral-item"
              >
                <span>
                  {t("brought", { referrer: r.referrerName, friend: r.friendName })}
                  <span className="text-muted-foreground"> · {date.format(r.createdAt)}</span>
                </span>
                <span
                  className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_STYLE[r.status])}
                >
                  {t(`status.${r.status}`)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
