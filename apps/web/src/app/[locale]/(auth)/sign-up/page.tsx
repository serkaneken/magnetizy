import { useTranslations } from "next-intl";
import { CenteredCard } from "@/components/centered-card";
import { SignUpForm } from "./sign-up-form";

export default function SignUpPage() {
  const t = useTranslations("Auth");
  return (
    <CenteredCard title={t("signUpTitle")}>
      <SignUpForm />
    </CenteredCard>
  );
}
