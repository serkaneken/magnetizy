import { withSystemAccess } from "@ai-asistan/db";
import { loadPlaybook, type ObjectionCode } from "@ai-asistan/engines/founder";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireFounder } from "@/lib/session";

export default function PlaybookPage() {
  return (
    <Suspense>
      <Playbook />
    </Suspense>
  );
}

const OBJECTIONS: ObjectionCode[] = [
  "too_expensive",
  "we_already_reply",
  "google_profile",
  "ai_mistakes",
  "no_time",
  "data_privacy",
];

const QUESTION_GROUPS = new Set([
  "guzellik-bakim",
  "saglik",
  "otomotiv",
  "yeme-icme",
  "konaklama-turizm",
  "emlak-insaat",
  "eticaret-perakende",
  "profesyonel-hizmet",
  "egitim",
  "etkinlik-eglence",
  "uretim-lojistik-b2b",
]);

async function Playbook() {
  const session = await requireFounder();
  const t = await getTranslations("Admin.playbook");
  const ta = await getTranslations("Admin.assessment");
  const tc = await getTranslations("Admin.card");
  const ts = await getTranslations("Admin.prospects.statuses");
  const locale = await getLocale();
  const groups = await withSystemAccess("founder playbook: view", loadPlaybook, {
    actorUserId: session.user.id,
  });

  return (
    <div className="grid gap-8">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>

      <details className="rounded-xl p-4 ring-1 ring-foreground/10">
        <summary className="cursor-pointer font-medium">{t("objectionsTitle")}</summary>
        <dl className="mt-3 grid gap-3 text-sm md:grid-cols-2">
          {OBJECTIONS.map((o) => (
            <div key={o}>
              <dt className="font-medium">{ta(`objections.${o}.q`)}</dt>
              <dd className="text-muted-foreground">{ta(`objections.${o}.a`)}</dd>
            </div>
          ))}
        </dl>
      </details>

      {groups
        .filter((g) => g.sectors.length > 0)
        .map((g, index) => {
          const question = QUESTION_GROUPS.has(g.slug)
            ? tc(`questions.${g.slug as "saglik"}`)
            : tc("questions.diger");
          return (
            <section key={g.slug} className="grid gap-3" data-testid={`group-${g.slug}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-xl font-semibold">
                  {index + 1}. {locale === "en" ? g.nameEn : g.nameTr}
                </h2>
                {g.score !== null && (
                  <span className="text-sm text-muted-foreground">
                    {t("score", { score: Math.round(g.score * 100) })}
                    {g.isPrior && (
                      <span className="ml-1 rounded bg-muted px-1 text-[10px]">{t("lowData")}</span>
                    )}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {t("mystery")}: “{question}”
              </p>

              <div className="grid gap-3 lg:grid-cols-2">
                {g.sectors.map((s) => (
                  <details
                    key={s.templateId}
                    className="group rounded-xl p-4 ring-1 ring-foreground/10 open:bg-muted/30"
                  >
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
                      <span className="grid gap-0.5">
                        <span className="font-medium">{s.sector}</span>
                        <span className="text-sm text-muted-foreground">{s.name}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {t("pipeline", { count: s.prospects.length })}
                      </span>
                    </summary>
                    <div className="mt-3 grid gap-3 text-sm">
                      <p>
                        <span className="text-muted-foreground">{t("pain")}: </span>
                        {s.painPoint}
                      </p>
                      <p>
                        <span className="text-muted-foreground">{t("solution")}: </span>
                        {s.aiAction}
                      </p>
                      <p className="rounded-lg bg-brand/10 p-3">
                        <span className="font-medium text-brand">{t("carrot")}: </span>
                        {s.trialWin}
                        <span className="block text-xs text-muted-foreground">
                          {t("kpi")}: {s.kpi}
                        </span>
                      </p>
                      <blockquote className="border-l-2 border-brand pl-3 italic">
                        <span className="block text-xs text-muted-foreground not-italic">{t("opening")}</span>
                        {ta("openings.pain", { sector: s.sector, pain: s.painPoint })}
                      </blockquote>
                      <p className="text-xs text-muted-foreground">
                        {t("compliance")}: {s.complianceNotes} · {t("difficulty", { value: s.difficulty })}
                      </p>
                      {s.prospects.length === 0 ? (
                        <p className="text-muted-foreground">{t("noPipeline")}</p>
                      ) : (
                        <ul className="grid gap-1">
                          {s.prospects.map((p) => (
                            <li key={p.id} className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                {p.businessName}
                                {p.area && <span className="text-muted-foreground"> · {p.area}</span>}
                                <span className="text-muted-foreground"> · {ts(p.status)}</span>
                              </span>
                              <Link
                                href={`/admin/visit-card/${s.templateId}?prospect=${p.id}`}
                                className="shrink-0 text-primary underline-offset-4 hover:underline"
                              >
                                {t("openCard")}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                      <Link
                        href={`/admin/prospects?template=${s.templateId}`}
                        className={buttonVariants({ size: "sm", className: "justify-self-start" })}
                      >
                        {t("find")}
                      </Link>
                    </div>
                  </details>
                ))}
              </div>

              {g.upsells.length > 0 && (
                <details className="rounded-xl p-3 text-sm ring-1 ring-foreground/10">
                  <summary className="cursor-pointer text-muted-foreground">
                    {t("upsells", { count: g.upsells.length })}
                  </summary>
                  <ul className="mt-2 grid gap-2 md:grid-cols-2">
                    {g.upsells.map((u) => (
                      <li key={`${u.sector}-${u.name}`}>
                        <span className="font-medium">{u.name}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          · {u.sector} · {t("engine", { engine: u.engine })}
                        </span>
                        <span className="block text-muted-foreground">🥕 {u.trialWin}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          );
        })}
    </div>
  );
}
