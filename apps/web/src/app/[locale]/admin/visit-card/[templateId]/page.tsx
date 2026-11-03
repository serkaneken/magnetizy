import { withSystemAccess } from "@ai-asistan/db";
import { buildVisitCard, getDemoKey, getProspect } from "@ai-asistan/engines/founder";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Link } from "@/i18n/navigation";
import { requireFounder } from "@/lib/session";
import { CardLayout } from "../card-layout";
import { ProspectDemo, ProspectPrepare, ProspectTalk } from "../prospect-pitch";

type Params = Promise<{ templateId: string }>;
type SearchParams = Promise<{ prospect?: string }>;

export default function VisitCardPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    <Suspense>
      <VisitCard params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const uuid = z.uuid();

/** Sector groups with a ready-made mystery shopper question in the messages. */
const QUESTION_GROUPS = [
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
  "diger",
] as const;

function isQuestionGroup(slug: string): slug is (typeof QUESTION_GROUPS)[number] {
  return (QUESTION_GROUPS as readonly string[]).includes(slug);
}

async function VisitCard({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const session = await requireFounder();
  const t = await getTranslations("Admin.card");
  const locale = await getLocale();
  const { templateId } = await params;
  const { prospect: prospectId } = await searchParams;
  if (!uuid.safeParse(templateId).success) notFound();

  const { card, prospect, demoKey } = await withSystemAccess(
    "founder visit card: view",
    async (tx) => {
      const prospect =
        prospectId && uuid.safeParse(prospectId).success ? await getProspect(tx, prospectId) : null;
      return {
        card: await buildVisitCard(tx, templateId),
        prospect,
        demoKey: prospect ? await getDemoKey(tx, prospect.demoOrganizationId) : null,
      };
    },
    { actorUserId: session.user.id },
  );
  if (!card) notFound();

  const slug = isQuestionGroup(card.groupSlug) ? card.groupSlug : "diger";
  const question = t(`questions.${slug}`);

  const summary = (
    // Folded next to a prospect's talk track; it is the whole card without one
    <details open={!prospect} className="rounded-xl p-4 ring-1 ring-foreground/10">
      <summary className="cursor-pointer font-medium">{t("summaryLabel")}</summary>
      <dl className="mt-3 grid gap-3">
        <div>
          <dt className="text-xs text-muted-foreground">{t("pain")}</dt>
          <dd>{card.offer.painPoint}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("solution")}</dt>
          <dd>{card.offer.aiAction}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("kpi")}</dt>
          <dd>{card.offer.kpi}</dd>
        </div>
      </dl>
    </details>
  );
  const extras = card.extras.length > 0 && (
    <details className="rounded-xl p-4 ring-1 ring-foreground/10">
      <summary className="cursor-pointer font-medium">
        {t("extrasLabel", { count: card.extras.length })}
      </summary>
      <ul className="mt-3 grid gap-3">
        {card.extras.map((e) => (
          <li key={e.name}>
            <p className="font-medium">{e.name}</p>
            <p className="text-sm text-muted-foreground">{e.trialWin}</p>
          </li>
        ))}
      </ul>
    </details>
  );
  const compliance = (
    <p className="text-xs text-muted-foreground">
      <span className="font-medium">{t("compliance")}: </span>
      {card.complianceNotes}
    </p>
  );

  return (
    // Made for a phone in the field: one job per tab; wide screens get two columns
    <article className={`mx-auto grid w-full gap-5 ${prospect ? "max-w-6xl" : "max-w-2xl"}`}>
      <Link
        href="/admin/prospects"
        className="text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        ← {t("back")}
      </Link>

      <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">
          {locale === "en" ? card.groupNameEn : card.groupNameTr}
          {" · "}
          {t("offerLabel")}: {card.offer.name}
        </p>
        <h1 className="text-2xl leading-tight font-semibold sm:text-3xl">
          {prospect ? prospect.businessName : card.offer.sector}
        </h1>
        <p className="text-muted-foreground">🥕 {card.offer.trialWin}</p>
      </header>

      {prospect ? (
        <CardLayout
          labels={{ talk: t("tabs.talk"), prepare: t("tabs.prepare"), demo: t("tabs.demo") }}
          talk={
            <>
              <ProspectTalk prospect={prospect} card={card} />
              {summary}
              {extras}
              {compliance}
            </>
          }
          prepare={
            <ProspectPrepare
              prospect={prospect}
              mysteryHint={t("test", { question })}
              sector={card.offer.sector}
            />
          }
          demo={<ProspectDemo prospect={prospect} card={card} demoKey={demoKey} templateId={templateId} />}
        />
      ) : (
        <>
          {summary}
          <section className="grid gap-1 rounded-xl bg-muted/60 p-4">
            <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("testLabel")}
            </h2>
            <p>{t("test", { question })}</p>
          </section>
          {extras}
          {compliance}
        </>
      )}
    </article>
  );
}
