import { withSystemAccess } from "@ai-asistan/db";
import { findHandover } from "@ai-asistan/engines/founder";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { CenteredCard } from "@/components/centered-card";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getSession } from "@/lib/session";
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
  const handover = await withSystemAccess("demo handover: show the claim page", (tx) =>
    findHandover(tx, token),
  );
  if (!handover) {
    return (
      <CenteredCard title={t("invalidTitle")}>
        <p className="text-sm text-muted-foreground" data-testid="claim-invalid">
          {t("invalid")}
        </p>
      </CenteredCard>
    );
  }
  const session = await getSession();
  const next = encodeURIComponent(`/claim/${token}`);
  return (
    <CenteredCard title={t("title", { business: handover.businessName })}>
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
