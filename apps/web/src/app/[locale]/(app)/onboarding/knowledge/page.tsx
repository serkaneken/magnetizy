import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { WizardShell } from "@/components/wizard-shell";
import { Link } from "@/i18n/navigation";
import { requireWizardStep } from "@/lib/onboarding";
import { loadKnowledgeSources } from "@/lib/setup-data";
import { AddSource } from "./add-source";
import { KnowledgeSearch } from "./knowledge-search";
import { SourceList } from "./source-list";

export default function KnowledgePage() {
  return (
    <Suspense>
      <KnowledgeStep />
    </Suspense>
  );
}

async function KnowledgeStep() {
  const t = await getTranslations("Knowledge");
  const { tenant } = await requireWizardStep("knowledge");
  const sources = await loadKnowledgeSources(tenant);
  return (
    <WizardShell step="knowledge" title={t("title")} description={t("description")}>
      <AddSource />
      <SourceList sources={sources} />
      {sources.some((s) => s.status === "ready") && <KnowledgeSearch />}
      {sources.length > 0 && (
        <Link href="/dashboard" className={buttonVariants({ size: "lg", className: "justify-self-start" })}>
          {t("continue")}
        </Link>
      )}
    </WizardShell>
  );
}
