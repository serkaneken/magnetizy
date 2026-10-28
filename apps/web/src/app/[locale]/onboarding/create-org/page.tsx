import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { CenteredCard } from "@/components/centered-card";
import { redirect } from "@/i18n/navigation";
import { latestOrganizationId, requireUser } from "@/lib/session";
import { CreateOrgForm } from "./create-org-form";

export default function CreateOrgPage() {
  return (
    <Suspense>
      <CreateOrg />
    </Suspense>
  );
}

async function CreateOrg() {
  const session = await requireUser();
  // Members already have a business: never create a second one by accident
  if (await latestOrganizationId(session.user.id)) {
    return redirect({ href: "/dashboard", locale: await getLocale() });
  }
  const t = await getTranslations("Onboarding");
  return (
    <CenteredCard title={t("createOrgTitle")} description={t("createOrgDescription")}>
      <CreateOrgForm />
    </CenteredCard>
  );
}
