import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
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
  const { session, organization } = await requireOrganization();
  const daysLeft = organization.trialEndsAt ? trialDaysLeft(organization.trialEndsAt) : null;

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
      <Card>
        <CardHeader>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t("nextStepLabel")}
          </p>
          <CardTitle className="text-lg">{t("nextStepTitle")}</CardTitle>
          <CardDescription>{t("nextStepDescription")}</CardDescription>
        </CardHeader>
        <CardFooter className="gap-3">
          {/* Enabled once the onboarding wizard ships (Sprint 1) */}
          <Button disabled>{t("nextStepCta")}</Button>
          <span className="text-sm text-muted-foreground">{t("comingSoon")}</span>
        </CardFooter>
      </Card>
    </div>
  );
}
