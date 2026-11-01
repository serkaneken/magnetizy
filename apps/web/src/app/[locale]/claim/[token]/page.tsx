import { withSystemAccess } from "@ai-asistan/db";
import { findHandover } from "@ai-asistan/engines/founder";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { CenteredCard } from "@/components/centered-card";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getSession, isMember } from "@/lib/session";
import { ClaimButton } from "./claim-button";

type Params = Promise<{ token: string }>;

/** The page a handover link opens: the owner sees their prepared business and takes it over. */
export default function ClaimPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <Claim params={params} />
    </Suspense>
  );
}

async function Claim({ params }: { params: Params }) {
  const t = await getTranslations("Claim");
  const { token } = await params;
  const link = await withSystemAccess("demo handover: show the claim page", (tx) => findHandover(tx, token));
  if (!link || link.status === "expired") {
    return (
      <CenteredCard title={t(link ? "expiredTitle" : "invalidTitle")}>
        <p className="text-sm text-muted-foreground" data-testid="claim-invalid">
          {t(link ? "expired" : "invalid")}
        </p>
      </CenteredCard>
    );
  }
  const session = await getSession();
  const next = encodeURIComponent(`/claim/${token}`);

  // Already taken over: the link is the owner's way back, never a second handover
  if (link.status === "claimed") {
    const owner = session ? await isMember(link.organizationId, session.user.id) : false;
    return (
      <CenteredCard title={t("claimedTitle", { business: link.businessName })}>
        <div className="grid gap-4" data-testid="claim-claimed">
          {owner ? (
            <>
              <p className="text-muted-foreground">{t("claimedOwner")}</p>
              <ClaimButton token={token} mode="open" />
            </>
          ) : session ? (
            <p className="text-sm text-muted-foreground">{t("claimedOther")}</p>
          ) : (
            <>
              <p className="text-muted-foreground">{t("claimedSignIn")}</p>
              <Link href={`/sign-in?next=${next}`} className={buttonVariants({ size: "lg" })}>
                {t("signInCta")}
              </Link>
            </>
          )}
        </div>
      </CenteredCard>
    );
  }

  return (
    <CenteredCard title={t("title", { business: link.businessName })}>
      <div className="grid gap-4" data-testid="claim">
        <p className="text-muted-foreground">{t("subtitle")}</p>
        <ul className="grid gap-1.5 text-sm">
          {(["prices", "page", "assistant", "trial"] as const).map((k) => (
            <li key={k}>✓ {t(`includes.${k}`)}</li>
          ))}
        </ul>
        {session ? (
          <ClaimButton token={token} />
        ) : (
          <div className="grid gap-2">
            <Link href={`/sign-up?next=${next}`} className={buttonVariants({ size: "lg" })}>
              {t("signUp")}
            </Link>
            <Link
              href={`/sign-in?next=${next}`}
              className="text-center text-sm text-muted-foreground underline underline-offset-4"
            >
              {t("signIn")}
            </Link>
          </div>
        )}
      </div>
    </CenteredCard>
  );
}
