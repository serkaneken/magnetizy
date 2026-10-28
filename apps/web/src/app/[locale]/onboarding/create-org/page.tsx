import { useTranslations } from "next-intl";
import { CenteredCard } from "@/components/centered-card";
import { CreateOrgForm } from "./create-org-form";

export default function CreateOrgPage() {
  const t = useTranslations("Onboarding");
  return (
    <CenteredCard title={t("createOrgTitle")} description={t("createOrgDescription")}>
      <CreateOrgForm />
    </CenteredCard>
  );
}
