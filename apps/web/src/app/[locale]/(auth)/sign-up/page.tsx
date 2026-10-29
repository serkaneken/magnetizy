import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { CenteredCard } from "@/components/centered-card";
import { SignedOutOnly } from "@/components/signed-out-only";
import { SignUpForm } from "./sign-up-form";

export default function SignUpPage() {
  const t = useTranslations("Auth");
  return (
    // The session check needs the request, so it streams in
    <Suspense>
      <SignedOutOnly>
        <CenteredCard title={t("signUpTitle")}>
          <SignUpForm />
        </CenteredCard>
      </SignedOutOnly>
    </Suspense>
  );
}
