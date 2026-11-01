import { withSystemAccess } from "@ai-asistan/db";
import { loadCommandCenter, type GroupRow } from "@ai-asistan/engines/founder";
import { ONBOARDING_STEPS } from "@ai-asistan/engines/onboarding/steps";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { ResetLinkButton } from "./reset-link-button";
import { requireFounder } from "@/lib/session";
import { trialDaysLeft } from "@/lib/trial";

export default function AdminPage() {
  return (
    <Suspense>
      <CommandCenter />
    </Suspense>
  );
}

const percent = (x: number) => Math.round(x * 100);

async function CommandCenter() {
  const session = await requireFounder();
  const t = await getTranslations("Admin");
  const locale = await getLocale();
  const cc = await withSystemAccess("founder command center: view", (tx) => loadCommandCenter(tx), {
    actorUserId: session.user.id,
  });
  const groupName = (g: GroupRow) => (locale === "en" ? g.nameEn : g.nameTr);
  const rec = cc.recommendation;
  const dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  // "%42" in Turkish, "42%" in English
  const percentFormat = new Intl.NumberFormat(locale, { style: "percent" });
  const funnelSteps = ["organizations", ...ONBOARDING_STEPS] as const;

  return (
    <div className="grid gap-8">
      {/* "I'm feeling lucky": one recommendation, one action */}
      <Card>
        <CardHeader>
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t("recommendationLabel")}
          </p>
          {rec?.bestTemplate ? (
            <>
              <CardTitle className="text-xl">{t("recommendationTitle", { group: groupName(rec) })}</CardTitle>
              <CardDescription>
                {rec.isPrior
                  ? t("reasonPrior", {
                      trials: rec.trials,
                      sector: rec.bestTemplate.sector,
                      name: rec.bestTemplate.name,
                    })
                  : t("reasonData", {
                      conversion: percent(rec.conversion ?? 0),
                      paid: rec.paid,
                      trials: rec.trials,
                    })}
              </CardDescription>
            </>
          ) : (
            <CardTitle>{t("noRecommendation")}</CardTitle>
          )}
        </CardHeader>
        {rec?.bestTemplate && (
          <CardFooter>
            <Link
              href={`/admin/prospects?template=${rec.bestTemplate.id}`}
              className={buttonVariants({ size: "lg" })}
            >
              {t("recommendationCta")}
            </Link>
          </CardFooter>
        )}
      </Card>

      <section className="grid gap-3">
        <h2 className="font-medium">{t("funnelTitle")}</h2>
        <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {funnelSteps.map((step) => (
            <li key={step} className="grid gap-1 rounded-xl p-3 ring-1 ring-foreground/10">
              <span className="text-2xl font-semibold tabular-nums">{cc.funnel[step]}</span>
              <span className="text-xs text-muted-foreground">{t(`funnel.${step}`)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-3">
        <div>
          <h2 className="font-medium">{t("groupsTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("groupsHint")}</p>
        </div>
        <div className="overflow-x-auto rounded-xl ring-1 ring-foreground/10">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-2 font-medium">{t("columns.group")}</th>
                <th className="p-2 text-right font-medium">{t("columns.score")}</th>
                <th className="p-2 text-right font-medium">{t("columns.sellable")}</th>
                <th className="p-2 text-right font-medium">{t("columns.reached")}</th>
                <th className="p-2 text-right font-medium">{t("columns.trials")}</th>
                <th className="p-2 text-right font-medium">{t("columns.paid")}</th>
                <th className="p-2 text-right font-medium">{t("columns.conversion")}</th>
                <th className="p-2 font-medium">{t("columns.card")}</th>
              </tr>
            </thead>
            <tbody>
              {cc.groups.map((g) => (
                <tr key={g.id} className="border-t">
                  <td className="p-2 font-medium">{groupName(g)}</td>
                  <td className="p-2 text-right tabular-nums">
                    {g.score === null ? "–" : percent(g.score)}
                    {g.score !== null && g.isPrior && (
                      <span className="ml-1 rounded bg-muted px-1 text-[10px] text-muted-foreground">
                        {t("lowData")}
                      </span>
                    )}
                  </td>
                  <td className="p-2 text-right tabular-nums">{g.sellableTemplates}</td>
                  <td className="p-2 text-right tabular-nums">{g.prospectsReached}</td>
                  <td className="p-2 text-right tabular-nums">{g.trials}</td>
                  <td className="p-2 text-right tabular-nums">{g.paid}</td>
                  <td className="p-2 text-right tabular-nums">
                    {g.conversion === null ? "–" : percentFormat.format(g.conversion)}
                  </td>
                  <td className="p-2">
                    {g.bestTemplate && (
                      <Link
                        href={`/admin/visit-card/${g.bestTemplate.id}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {t("openCard")}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="font-medium">{t("organizationsTitle")}</h2>
        {cc.organizations.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noOrganizations")}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl ring-1 ring-foreground/10">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2 font-medium">{t("columns.business")}</th>
                  <th className="p-2 font-medium">{t("columns.sector")}</th>
                  <th className="p-2 font-medium">{t("columns.signedUp")}</th>
                  <th className="p-2 font-medium">{t("columns.nextStep")}</th>
                  <th className="p-2 font-medium">{t("columns.trial")}</th>
                  <th className="p-2 font-medium">{t("columns.owner")}</th>
                </tr>
              </thead>
              <tbody>
                {cc.organizations.map((o) => (
                  <tr key={o.id} className="border-t">
                    <td className="p-2 font-medium">{o.name}</td>
                    <td className="p-2 text-muted-foreground">{o.sector ?? "–"}</td>
                    <td className="p-2 text-muted-foreground">{dateFormat.format(o.createdAt)}</td>
                    <td className="p-2">{t(`steps.${o.nextStep ?? "done"}`)}</td>
                    <td className="p-2">
                      {o.paid
                        ? t("paid")
                        : o.trialEndsAt
                          ? t("daysLeft", { days: trialDaysLeft(o.trialEndsAt) })
                          : "–"}
                    </td>
                    <td className="p-2">
                      {o.owner ? (
                        <span className="grid gap-1">
                          <span className="text-xs text-muted-foreground">{o.owner.email}</span>
                          <ResetLinkButton userId={o.owner.userId} name={o.owner.name} />
                        </span>
                      ) : (
                        "–"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
