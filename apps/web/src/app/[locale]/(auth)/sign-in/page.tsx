import { useTranslations } from "next-intl";
import { CenteredCard } from "@/components/centered-card";
import { SignInForm } from "./sign-in-form";

export default function SignInPage() {
  const t = useTranslations("Auth");
  return (
    <CenteredCard title={t("signInTitle")}>
      <SignInForm />
    </CenteredCard>
  );
}
