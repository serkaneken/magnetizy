import {
  buildPitch,
  readAssessment,
  sampleServices,
  type Gap,
  type VisitCard,
} from "@ai-asistan/engines/founder";
import { auditGoogleProfile } from "@ai-asistan/engines/growth";
import { cn } from "cn";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { MysteryTestForm, WebsiteScanForm } from "./assessment-forms";
import { DemoBuilder } from "./demo-builder";
import { HandoverButton } from "./handover-button";
import { GoogleCheck } from "./google-check";

interface ProspectRow {
  id: string;
  businessName: string;
  city: string | null;
  district: string | null;
  publicPhone: string | null;
  website: string | null;
  googlePlaceId: string | null;
  /** Set once the owner took the demo over */
  organizationId: string | null;
  websiteScan: unknown;
  mysteryTest: unknown;
  googleProfile: unknown;
}

const SEVERITY_STYLE: Record<Gap["severity"], string> = {
  3: "bg-destructive/10 text-destructive",
  2: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  1: "bg-muted text-muted-foreground",
};

/** Talk track for one prospect, built from the catalog and the evidence gathered before the visit. */
export async function ProspectTalk({ prospect, card }: { prospect: ProspectRow; card: VisitCard }) {
  const t = await getTranslations("Admin.assessment");
  const { scan, mystery, google } = readAssessment(prospect);
  const pitch = buildPitch({ template: card.offer, website: prospect.website, scan, mystery, google });

  // Channel names read naturally inside sentences ("WhatsApp'tan")
  const params = (p: Record<string, string | number>) => ({
    ...p,
    channel: typeof p.channel === "string" ? t(`channelFrom.${p.channel as "whatsapp"}`) : "",
  });

  return (
    <section className="grid gap-4 rounded-xl bg-brand/5 p-4 ring-1 ring-brand/30">
      <h2 className="text-xs font-medium tracking-wide text-brand uppercase">{t("pitchTitle")}</h2>

      <div className="grid gap-1">
        <h3 className="text-xs text-muted-foreground">{t("openingTitle")}</h3>
        <blockquote className="text-lg leading-snug" data-testid="opening">
          {pitch.opening.code === "pain"
            ? t("openings.pain", { sector: card.offer.sector, pain: pitch.painPoint })
            : t(`openings.${pitch.opening.code}`, params(pitch.opening.params))}
        </blockquote>
      </div>

      <div className="grid gap-1">
        <h3 className="text-xs text-muted-foreground">{t("carrotTitle")}</h3>
        <p className="font-medium">🥕 {pitch.carrot.trialWin}</p>
        <p className="text-xs text-muted-foreground">{t("measure", { kpi: pitch.carrot.kpi })}</p>
      </div>

      {pitch.offerHostedPage && <p className="rounded-lg bg-background p-3 text-sm">{t("hostedOffer")}</p>}

      <div className="grid gap-2">
        <h3 className="text-xs text-muted-foreground">{t("gapsTitle")}</h3>
        {pitch.gaps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noGaps")}</p>
        ) : (
          <ul className="grid gap-2" data-testid="gaps">
            {pitch.gaps.map((g) => (
              <li key={g.code} className="grid gap-1 text-sm">
                <span
                  className={cn(
                    "w-fit rounded px-1.5 py-0.5 text-[10px] font-medium",
                    SEVERITY_STYLE[g.severity],
                  )}
                >
                  {t(`severity.${g.severity}`)}
                </span>
                {t(`gaps.${g.code}`, params(g.params))}
              </li>
            ))}
          </ul>
        )}
      </div>

      {pitch.questions.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-xs text-muted-foreground">{t("questionsTitle")}</h3>
          <ul className="grid list-disc gap-1 pl-5 text-sm">
            {pitch.questions.map((q) => (
              <li key={q}>{t(`questions.${q}`)}</li>
            ))}
          </ul>
        </div>
      )}

      <details className="rounded-lg bg-background p-3">
        <summary className="cursor-pointer text-sm font-medium">{t("objectionsTitle")}</summary>
        <dl className="mt-3 grid gap-3 text-sm">
          {pitch.objections.map((o) => (
            <div key={o}>
              <dt className="font-medium">{t(`objections.${o}.q`)}</dt>
              <dd className="text-muted-foreground">{t(`objections.${o}.a`)}</dd>
            </div>
          ))}
        </dl>
      </details>

      <div className="grid gap-1">
        <h3 className="text-xs text-muted-foreground">{t("closingTitle")}</h3>
        <p>{t("closing")}</p>
      </div>
      <p className="text-xs text-muted-foreground">{t("principles")}</p>
    </section>
  );
}

/** Evidence to gather before the visit; each finding sharpens the talk track. */
export async function ProspectPrepare({
  prospect,
  mysteryHint,
  sector,
}: {
  prospect: ProspectRow;
  mysteryHint: string;
  sector: string;
}) {
  const t = await getTranslations("Admin.assessment");
  const ts = await getTranslations("Sleeping");
  const { scan, mystery, google } = readAssessment(prospect);
  return (
    <section className="grid gap-5 rounded-xl p-4 ring-1 ring-foreground/10">
      <div>
        <h2 className="font-medium">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>
      <WebsiteScanForm prospectId={prospect.id} website={prospect.website} scan={scan} />
      <MysteryTestForm prospectId={prospect.id} test={mystery} instructions={mysteryHint} />
      <div className="grid gap-1 rounded-lg bg-brand/5 p-3 text-sm ring-1 ring-brand/20">
        <p className="font-medium">💤 {ts("visitTitle")}</p>
        <p className="text-muted-foreground">{ts("visitHint")}</p>
        <Link
          href={`/admin/sleeping?sector=${encodeURIComponent(sector)}`}
          className="underline underline-offset-4"
        >
          {ts("visitCta")}
        </Link>
      </div>
      <GoogleCheck
        prospectId={prospect.id}
        profile={google}
        audit={google ? auditGoogleProfile(google) : null}
      />
    </section>
  );
}

/** What to show and leave behind: the prospect's own demo and a review poster as a gift. */
export async function ProspectDemo({
  prospect,
  card,
  demoKey,
  templateId,
}: {
  prospect: ProspectRow;
  card: VisitCard;
  demoKey: string | null;
  templateId: string;
}) {
  const tp = await getTranslations("Poster");
  const ta = await getTranslations("Admin.assessment");
  const th = await getTranslations("Admin.handover");
  // Already the owner's business: nothing to build or hand over again
  if (prospect.organizationId) {
    return (
      <section
        className="grid gap-2 rounded-xl bg-brand/5 p-4 ring-1 ring-brand/30"
        data-testid="demo-claimed"
      >
        <h3 className="font-medium">✓ {th("claimedTitle")}</h3>
        <p className="text-sm text-muted-foreground">{th("claimedText")}</p>
      </section>
    );
  }
  return (
    <section className="grid gap-5 rounded-xl p-4 ring-1 ring-foreground/10">
      <DemoBuilder
        appUrl={(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}
        demoKey={demoKey}
        defaults={{
          prospectId: prospect.id,
          sectorTemplateId: templateId,
          businessName: prospect.businessName,
          city: [prospect.district, prospect.city].filter(Boolean).join(", "),
          phone: prospect.publicPhone ?? "",
          services: sampleServices(card.offer.sector),
        }}
      />
      {demoKey && (
        <div className="grid gap-2 border-t pt-4">
          <h3 className="font-medium">🤝 {th("title")}</h3>
          <p className="text-sm text-muted-foreground">{th("hint")}</p>
          <HandoverButton prospectId={prospect.id} businessName={prospect.businessName} />
        </div>
      )}
      <div className="grid gap-2 border-t pt-4">
        <h3 className="font-medium">{tp("gift")}</h3>
        {prospect.googlePlaceId ? (
          <>
            <p className="text-sm text-muted-foreground">{ta("giftHint")}</p>
            <Link
              href={`/poster/prospect/${prospect.id}`}
              className={buttonVariants({ className: "justify-self-start" })}
            >
              {tp("open")}
            </Link>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{ta("giftNeedsGoogle")}</p>
        )}
      </div>
    </section>
  );
}
