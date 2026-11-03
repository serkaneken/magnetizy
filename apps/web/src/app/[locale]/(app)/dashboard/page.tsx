import { withTenant } from "@ai-asistan/db";
import { countKnowledgeGaps } from "@ai-asistan/engines/knowledge";
import { countPendingAppointments, countWaiting } from "@ai-asistan/engines/messaging";
import { loadBusinessResults } from "@ai-asistan/engines/metrics";
import { getOnboardingProgress, nextOnboardingStep } from "@ai-asistan/engines/onboarding";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { STEP_PATHS } from "@/lib/onboarding";
import { requireOrganization } from "@/lib/session";
import { trialDaysLeft } from "@/lib/trial";

export default function DashboardPage() {
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const t = await getTranslations("Dashboard");
  const { session, organization, tenant } = await requireOrganization();
  const daysLeft = organization.trialEndsAt ? trialDaysLeft(organization.trialEndsAt) : null;
  // Setup is for members who manage the whole business
  const canSetUp = tenant.locationScope === "all";
  const step = canSetUp
    ? nextOnboardingStep(await withTenant(tenant, (db) => getOnboardingProgress(db)))
    : null;
  const href = step ? STEP_PATHS[step] : undefined;
  // A customer waiting for an answer is money on the table: it outranks every setup step.
  // An appointment waiting for one click comes first: it is the sale itself.
  const { appointments, waiting, gaps, week } = await withTenant(tenant, async (db) => ({
    appointments: await countPendingAppointments(db),
    waiting: await countWaiting(db),
    // Teaching the assistant is a manager's job, like setup
    gaps: canSetUp ? await countKnowledgeGaps(db) : 0,
    week: (
      await loadBusinessResults(db, {
        now: new Date(),
        trialStartedAt: organization.createdAt,
        freezeReports: tenant.locationScope === "all",
      })
    ).last7Days,
  }));

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title", { name: session.user.name })}</h1>
        <p className="text-muted-foreground">
          {organization.name}
          {daysLeft !== null && <> · {t("trialDaysLeft", { days: daysLeft })}</>}
        </p>
      </div>

      {/* "I'm feeling lucky": exactly one next action */}
      {appointments > 0 ? (
        <Card className="ring-brand/40" data-testid="next-appointments">
          <CardHeader>
            <p className="text-xs font-medium tracking-wide text-brand uppercase">{t("nextStepLabel")}</p>
            <CardTitle className="text-lg">{t("appointmentsTitle", { count: appointments })}</CardTitle>
            <CardDescription>{t("appointmentsDescription")}</CardDescription>
          </CardHeader>
          <CardFooter>
            <Link href="/appointments" className={buttonVariants()}>
              {t("appointmentsCta")}
            </Link>
          </CardFooter>
        </Card>
      ) : waiting > 0 ? (
        <Card className="ring-amber-500/40">
          <CardHeader>
            <p className="text-xs font-medium tracking-wide text-amber-700 uppercase dark:text-amber-400">
              {t("nextStepLabel")}
            </p>
            <CardTitle className="text-lg">{t("waitingTitle", { count: waiting })}</CardTitle>
            <CardDescription>{t("waitingDescription")}</CardDescription>
          </CardHeader>
          <CardFooter>
            <Link href="/inbox" className={buttonVariants()}>
              {t("waitingCta")}
            </Link>
          </CardFooter>
        </Card>
      ) : step ? (
        <Card>
          <CardHeader>
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("nextStepLabel")}
            </p>
            <CardTitle className="text-lg">{t(`steps.${step}.title`)}</CardTitle>
            <CardDescription>{t(`steps.${step}.description`)}</CardDescription>
          </CardHeader>
          <CardFooter className="gap-3">
            {href ? (
              <Link href={href} className={buttonVariants()}>
                {t(`steps.${step}.cta`)}
              </Link>
            ) : (
              <>
                {/* Screens for the later steps ship with the rest of Sprint 1 */}
                <Button disabled>{t(`steps.${step}.cta`)}</Button>
                <span className="text-sm text-muted-foreground">{t("comingSoon")}</span>
              </>
            )}
          </CardFooter>
        </Card>
      ) : gaps > 0 ? (
        <Card className="ring-amber-500/40" data-testid="next-gaps">
          <CardHeader>
            <p className="text-xs font-medium tracking-wide text-amber-700 uppercase dark:text-amber-400">
              {t("nextStepLabel")}
            </p>
            <CardTitle className="text-lg">{t("gapsTitle", { count: gaps })}</CardTitle>
            <CardDescription>{t("gapsDescription")}</CardDescription>
          </CardHeader>
          <CardFooter>
            <Link href="/settings/knowledge#gaps" className={buttonVariants()}>
              {t("gapsCta")}
            </Link>
          </CardFooter>
        </Card>
      ) : (
        canSetUp && (
          <p className="text-muted-foreground">
            {t("setupDone")}{" "}
            <Link href="/settings" className="text-foreground underline underline-offset-4">
              {t("editSettings")}
            </Link>
          </p>
        )
      )}
      {(week.customers > 0 || step === null) && (
        <section
          className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10"
          data-testid="week-strip"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">{t("weekTitle")}</h2>
            <span className="flex flex-wrap gap-3 text-sm">
              <Link href="/summary" className="font-medium text-brand hover:underline">
                {t("weekSummary")}
              </Link>
              <Link href="/results" className="text-muted-foreground hover:text-foreground">
                {t("weekMore")}
              </Link>
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-3">
            {[
              { value: week.answered, label: t("weekAnswered") },
              { value: week.answeredAfterHours, label: t("weekAfterHours") },
              { value: week.sales.appointmentsRequested, label: t("weekAppointments") },
            ].map((item) => (
              <div key={item.label} className="grid gap-0.5">
                <dd className="text-3xl font-semibold tracking-tight text-brand tabular-nums">
                  {item.value}
                </dd>
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
