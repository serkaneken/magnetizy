import { withSystemAccess } from "@ai-asistan/db";
import { findPasswordReset } from "@ai-asistan/engines/founder";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { CenteredCard } from "@/components/centered-card";
import { ResetForm } from "./reset-form";

type Params = Promise<{ token: string }>;

/** Opened from the link the founder sent: set a new password, then sign in with it. */
export default function ResetPasswordPage({ params }: { params: Params }) {
  return (
    <Suspense>
      <Reset params={params} />
    </Suspense>
  );
}

async function Reset({ params }: { params: Params }) {
  const t = await getTranslations("Reset");
  const { token } = await params;
  const reset = await withSystemAccess("password reset: show the page", (tx) => findPasswordReset(tx, token));
  if (!reset) {
    return (
      <CenteredCard title={t("invalidTitle")}>
        <p className="text-sm text-muted-foreground" data-testid="reset-invalid">
          {t("invalid")}
        </p>
      </CenteredCard>
    );
  }
  return (
    <CenteredCard
      title={t("title", { name: reset.name })}
      description={t("subtitle", { email: reset.email })}
    >
      <ResetForm token={token} />
    </CenteredCard>
  );
}
