import { withTenant } from "@ai-asistan/db";
import { loadWeeklySummary, type WeeklySummary } from "@ai-asistan/engines/metrics";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireOrganization } from "@/lib/session";
import { SendNow } from "./send-now";

export default function SummaryPage() {
  return (
    <Suspense>
      <Summary />
    </Suspense>
  );
}

const ACTION_HREF: Record<WeeklySummary["action"]["code"], string> = {
  pending_appointments: "/appointments",
  waiting: "/inbox",
  gap: "/settings/knowledge#gaps",
  quiet: "/inbox",
  share_page: "/settings/channel",
  keep_going: "/results",
};

function lira(minor: number): string {
  return `${Math.round(minor / 100).toLocaleString("tr-TR")} TL`;
}

/** The owner's week on one screen: what happened, in money where it counts, and the one next step. */
async function Summary() {
  const t = await getTranslations("Summary");
  const locale = await getLocale();
  const { tenant } = await requireOrganization();
  const { frozen, from, to, summary: s } = await withTenant(tenant, (db) => loadWeeklySummary(db));
  const days = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });
  // The frozen week ends at Monday 00:00; show its last day
  const lastDay = new Date(to.getTime() - (frozen ? 1 : 0));
  const trend = s.customers - s.previousCustomers;

  const tiles = [
    { label: t("tiles.answered"), value: s.answered },
    { label: t("tiles.afterHours"), value: s.answeredAfterHours },
    { label: t("tiles.requested"), value: s.appointmentsRequested },
    { label: t("tiles.confirmedValue"), value: lira(s.confirmedValueMinor) },
    ...(s.bookingLinksSent ? [{ label: t("tiles.bookingLinks"), value: s.bookingLinksSent }] : []),
    ...(s.followUpsBooked ? [{ label: t("tiles.followUpsBooked"), value: s.followUpsBooked }] : []),
    { label: t("tiles.quiet"), value: s.quiet },
  ];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="text-muted-foreground">
            {frozen ? t("period", { from: days.format(from), to: days.format(lastDay) }) : t("preview")}
          </p>
        </div>
        {tenant.locationScope === "all" && <SendNow />}
      </div>

      <section
        className="grid gap-2 rounded-2xl bg-brand-gradient p-6 text-white sm:p-8"
        data-testid="summary-headline"
      >
        <p className="text-2xl leading-snug font-semibold text-balance sm:text-3xl">
          {s.customers === 0
            ? t("headlineEmpty")
            : t("headline", { customers: s.customers, afterHours: s.answeredAfterHours })}
        </p>
        {s.confirmedValueMinor > 0 && (
          <p className="text-lg opacity-95">
            {t("money", { count: s.appointmentsConfirmed, value: lira(s.confirmedValueMinor) })}
          </p>
        )}
        {s.previousCustomers > 0 && trend !== 0 && (
          <p className="text-sm opacity-90">
            {t(trend > 0 ? "trendUp" : "trendDown", { count: Math.abs(trend) })}
          </p>
        )}
      </section>

      <section
        className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-brand/30"
        data-testid="summary-action"
      >
        <p className="text-xs font-medium tracking-wide text-brand uppercase">{t("actionLabel")}</p>
        <p className="text-lg font-medium">
          {t(`actions.${s.action.code}`, { count: s.action.count, question: s.topGap?.question ?? "" })}
        </p>
        <Link
          href={ACTION_HREF[s.action.code]}
          className={buttonVariants({ className: "justify-self-start" })}
        >
          {t(`actionCta.${s.action.code}`)}
        </Link>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="grid gap-0.5 rounded-xl bg-background p-4 ring-1 ring-foreground/10"
          >
            <span className="text-2xl font-semibold tabular-nums">{tile.value}</span>
            <span className="text-xs text-muted-foreground">{tile.label}</span>
          </div>
        ))}
      </div>

      {s.topGap && (
        <p className="rounded-2xl bg-background p-5 text-sm ring-1 ring-foreground/10">
          {t("topGap", { question: s.topGap.question, times: s.topGap.times })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{t("note")}</p>
    </div>
  );
}
