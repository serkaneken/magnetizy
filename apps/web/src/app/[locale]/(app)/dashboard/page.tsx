import { withTenant } from "@ai-asistan/db";
import { countWaiting } from "@ai-asistan/engines/messaging";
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
  // A customer waiting for an answer is money on the table: it outranks every setup step
  const waiting = await withTenant(tenant, (db) => countWaiting(db));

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
      {waiting > 0 ? (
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
    </div>
  );
}
