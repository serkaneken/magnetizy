import { getDb, withTenant } from "@ai-asistan/db";
import { businessProfiles, catalogItems, sectorTemplates } from "@ai-asistan/db/schema";
import { formatPrice, referralResults } from "@ai-asistan/engines/messaging";
import { auditGoogleProfile, readGoogleProfile } from "@ai-asistan/engines/growth";
import { loadBusinessResults, type ReportMetrics, type StoredReport } from "@ai-asistan/engines/metrics";
import { cn } from "cn";
import { eq } from "drizzle-orm";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireOrganization } from "@/lib/session";

// Audit findings worded for the owner (shared with the founder's visit card)
const GOOGLE_GAP_KEYS: Partial<Record<string, string>> = {
  behind_competitors_rating: "google_behind_rating",
  behind_competitors_reviews: "google_behind_reviews",
  low_rating: "google_low_rating",
  few_reviews: "google_few_reviews",
  no_hours: "google_no_hours",
};

export default function ResultsPage() {
  return (
    <Suspense>
      <Results />
    </Suspense>
  );
}

function Tile({ label, value, tone }: { label: string; value: ReactNode; tone?: "warn" | "good" }) {
  return (
    <div className="grid gap-1 rounded-xl bg-background p-4 ring-1 ring-foreground/10">
      <span
        className={cn(
          "text-3xl font-semibold tracking-tight tabular-nums",
          tone === "warn" && "text-amber-600 dark:text-amber-400",
          tone === "good" && "text-brand",
        )}
      >
        {value}
      </span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}

function Pillar({
  title,
  subtitle,
  badge,
  children,
}: {
  title: string;
  subtitle: string;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid content-start gap-4 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {badge && (
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {badge}
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

async function Results() {
  const t = await getTranslations("Results");
  const tg = await getTranslations("Admin.assessment.gaps");
  const locale = await getLocale();
  const { tenant, organization } = await requireOrganization();
  const now = new Date();

  const { results, profile, prices, referred } = await withTenant(tenant, async (db) => ({
    referred: await referralResults(db, new Date(now.getTime() - 30 * 86_400_000)),
    results: await loadBusinessResults(db, {
      now,
      trialStartedAt: organization.createdAt,
      freezeReports: tenant.locationScope === "all",
    }),
    profile: (await db.select(businessProfiles))[0] ?? null,
    prices: (await db.select(catalogItems))
      .filter((c) => c.isActive && c.priceMinor !== null)
      .map((c) => c.priceMinor as number),
  }));
  // The sector's carrot and metric come straight from the product catalog spreadsheet
  const [template] = profile?.sectorTemplateId
    ? await getDb()
        .select({ trialWin: sectorTemplates.trialWin, kpi: sectorTemplates.kpi })
        .from(sectorTemplates)
        .where(eq(sectorTemplates.id, profile.sectorTemplateId))
    : [];

  const google = readGoogleProfile(profile?.googleProfile, now);
  const googleAudit = google ? auditGoogleProfile(google) : null;
  const week = results.last7Days;
  const month = results.last30Days;
  const average = prices.length ? Math.round(prices.reduce((s, p) => s + p, 0) / prices.length) : null;
  const money = (minor: number) => formatPrice(minor, "TRY");
  const goal = profile?.monthlyGoal ?? null;
  const goalPercent = goal ? Math.min(100, Math.round((month.answered / goal) * 100)) : 0;
  const founderWhatsapp = process.env.CONTACT_WHATSAPP?.replace(/\D/g, "");
  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" });

  const reportCard = (report: StoredReport) => {
    const m: ReportMetrics = report.metrics;
    const isFinal = report.kind === "day7";
    return (
      <article
        key={report.kind}
        className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10"
        data-testid={`report-${report.kind}`}
      >
        <p className="text-xs font-medium tracking-wide text-brand uppercase">
          {t(`reports.${report.kind}`)}
        </p>
        {m.bestLocation && (
          <p className="font-medium">
            {t("reportChain", { best: m.bestLocation, missed: m.mostMissedLocation ?? "none" })}
          </p>
        )}
        <p className="text-lg font-semibold">
          {t("reportLine", { answered: m.answered, afterHours: m.answeredAfterHours })}
        </p>
        {m.potentialValueMinor !== null && m.answeredAfterHours > 0 && (
          <p className="text-muted-foreground">
            {t("potential", { count: m.answeredAfterHours, value: money(m.potentialValueMinor) })}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {t("frozen", { date: dateFormat.format(report.periodEnd) })}
        </p>
        {isFinal && founderWhatsapp && (
          <a
            href={`https://wa.me/${founderWhatsapp}?text=${encodeURIComponent(t("continueMessage", { business: organization.name }))}`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({
              size: "lg",
              className: "justify-self-start bg-brand text-brand-foreground hover:bg-brand/90",
            })}
          >
            {t("continueCta")}
          </a>
        )}
      </article>
    );
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Link href="/summary" className={buttonVariants({ variant: "outline", size: "sm" })}>
          📊 {t("weeklySummary")}
        </Link>
      </div>

      {/* One sentence on top: what the assistant did, then what it may be worth */}
      <section
        className="grid gap-3 rounded-2xl bg-brand p-6 text-brand-foreground sm:p-8"
        data-testid="results-headline"
      >
        <p className="text-2xl leading-snug font-semibold text-balance sm:text-3xl">
          {week.customers === 0
            ? t("headlineEmpty")
            : t("headline", { answered: week.answered, afterHours: week.answeredAfterHours })}
        </p>
        {week.sales.appointmentsConfirmed > 0 && (
          <p className="text-lg font-medium" data-testid="results-sales">
            {t("salesHeadline", {
              count: week.sales.appointmentsConfirmed,
              value: money(week.sales.confirmedValueMinor),
            })}
          </p>
        )}
        {referred.customers > 0 && (
          <Link
            href="/referrals"
            className="text-lg font-medium hover:underline"
            data-testid="results-referrals"
          >
            🎁 {t("referrals", { count: referred.customers, value: money(referred.valueMinor) })}
          </Link>
        )}
        {week.potentialValueMinor !== null && week.answeredAfterHours > 0 && average !== null && (
          <div className="grid gap-1">
            <p className="text-lg opacity-95">
              {t("potential", { count: week.answeredAfterHours, value: money(week.potentialValueMinor) })}
            </p>
            <p className="text-xs opacity-75">
              {t("potentialFormula", { count: week.answeredAfterHours, average: money(average) })}
            </p>
          </div>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="grid content-start gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
          <h2 className="font-semibold">{t("goalTitle")}</h2>
          {goal ? (
            <>
              <p className="text-sm text-muted-foreground">
                {t("goalProgress", { answered: month.answered, goal })}
              </p>
              <div
                className="h-3 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={goalPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-full bg-brand" style={{ width: `${goalPercent}%` }} />
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{t("goalMissing")}</p>
              <Link
                href="/settings/business"
                className={buttonVariants({
                  size: "sm",
                  variant: "outline",
                  className: "justify-self-start",
                })}
              >
                {t("goalSet")}
              </Link>
            </>
          )}
        </section>
        {template && (
          <section className="grid content-start gap-2 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
            <h2 className="font-semibold">🥕 {t("carrotTitle")}</h2>
            <p>{template.trialWin}</p>
            <p className="text-xs text-muted-foreground">{t("measure", { kpi: template.kpi })}</p>
          </section>
        )}
      </div>

      <Pillar title={t("pillars.capture.title")} subtitle={t("pillars.capture.subtitle")}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label={t("tiles.customers")} value={week.customers} />
          <Tile label={t("tiles.answered")} value={week.answered} tone="good" />
          <Tile label={t("tiles.afterHours")} value={week.answeredAfterHours} tone="good" />
          <Tile label={t("tiles.byAssistant")} value={week.answeredByAssistant} />
          <Tile label={t("tiles.handedOff")} value={week.handedOff} />
          <Tile
            label={t("tiles.waiting")}
            value={week.waitingForBusiness}
            tone={week.waitingForBusiness ? "warn" : undefined}
          />
          <Tile
            label={t("tiles.staffReply")}
            value={
              week.medianStaffReplyMinutes === null
                ? "–"
                : week.medianStaffReplyMinutes < 1
                  ? t("tiles.underMinute")
                  : t("tiles.minutes", { count: week.medianStaffReplyMinutes })
            }
          />
        </div>
        {week.waitingForBusiness > 0 && (
          <Link href="/inbox" className={buttonVariants({ className: "justify-self-start" })}>
            {t("waitingCta")}
          </Link>
        )}
      </Pillar>

      <Pillar title={t("pillars.sell.title")} subtitle={t("pillars.sell.subtitle")}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label={t("tiles.requested")} value={week.sales.appointmentsRequested} tone="good" />
          <Tile label={t("tiles.requestedAfterHours")} value={week.sales.appointmentsRequestedAfterHours} />
          <Tile label={t("tiles.confirmed")} value={week.sales.appointmentsConfirmed} tone="good" />
          <Tile label={t("tiles.confirmedValue")} value={money(week.sales.confirmedValueMinor)} tone="good" />
          <Tile label={t("tiles.addOns")} value={week.sales.addOnsAccepted} />
          <Tile label={t("tiles.followUps")} value={week.sales.followUpsSent} />
          <Tile label={t("tiles.followUpsBooked")} value={week.sales.followUpsBooked} />
          {profile?.bookingUrl && (
            <Tile label={t("tiles.bookingLinks")} value={week.sales.bookingLinksSent} tone="good" />
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("salesNote")}</p>
      </Pillar>

      <div className="grid gap-4 md:grid-cols-2">
        <Pillar title={t("pillars.found.title")} subtitle={t("pillars.found.subtitle")}>
          {google && googleAudit ? (
            <div className="grid gap-3 text-sm" data-testid="google-results">
              {googleAudit.ratingRank !== null && googleAudit.totalCompared > 1 && (
                <p className="text-lg font-semibold">
                  {t("googleRank", { rank: googleAudit.ratingRank, total: googleAudit.totalCompared })}
                </p>
              )}
              <p>{t("googleYou", { rating: google.rating ?? "–", reviews: google.reviewCount ?? 0 })}</p>
              {googleAudit.competitorAverage && (
                <p className="text-muted-foreground">
                  {t("googleAverage", {
                    rating: googleAudit.competitorAverage.rating,
                    reviews: googleAudit.competitorAverage.reviewCount,
                  })}
                </p>
              )}
              {googleAudit.findings.length === 0 ? (
                <p className="text-brand">{t("googleAllGood")}</p>
              ) : (
                <ul className="grid list-disc gap-1 pl-5">
                  {googleAudit.findings
                    .filter((f) => GOOGLE_GAP_KEYS[f.code])
                    .map((f) => (
                      <li key={f.code}>{tg(GOOGLE_GAP_KEYS[f.code] as "google_low_rating", f.params)}</li>
                    ))}
                </ul>
              )}
            </div>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {profile?.googleProfile ? t("googleStale") : t("googleConnect")}
              </p>
              <Link
                href="/settings/google"
                className={buttonVariants({
                  size: "sm",
                  variant: "outline",
                  className: "justify-self-start",
                })}
              >
                {t("googleConnectCta")}
              </Link>
            </>
          )}
        </Pillar>
        <Pillar title={t("pillars.return.title")} subtitle={t("pillars.return.subtitle")}>
          <p className="text-sm text-muted-foreground">{t("returnText")}</p>
          <Link href="/win-back" className={buttonVariants({ className: "justify-self-start" })}>
            {t("returnCta")}
          </Link>
          <p className="text-xs text-muted-foreground">{t("returnSoon")}</p>
        </Pillar>
      </div>

      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">{t("reportsTitle")}</h2>
        {results.reports.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("reportsEmpty")}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">{results.reports.map(reportCard)}</div>
        )}
      </section>
    </div>
  );
}
