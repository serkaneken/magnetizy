import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { CenteredCard } from "@/components/centered-card";
import { SignedOutOnly } from "@/components/signed-out-only";
import { SignInForm } from "./sign-in-form";

export default function SignInPage() {
  const t = useTranslations("Auth");
  return (
    // The session check needs the request, so it streams in
    <Suspense>
      <SignedOutOnly>
        <CenteredCard title={t("signInTitle")}>
          {/* Forgotten passwords are reset by us on WhatsApp until password emails exist */}
          <SignInForm supportWhatsapp={process.env.CONTACT_WHATSAPP?.replace(/\D/g, "") || null} />
        </CenteredCard>
      </SignedOutOnly>
    </Suspense>
  );
}
