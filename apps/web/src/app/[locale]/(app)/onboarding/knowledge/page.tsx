import { withTenant } from "@ai-asistan/db";
import { listKnowledgeSources } from "@ai-asistan/engines/knowledge";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { WizardShell } from "@/components/wizard-shell";
import { Link } from "@/i18n/navigation";
import { requireWizardStep } from "@/lib/onboarding";
import { AddSource } from "./add-source";
import { KnowledgeSearch } from "./knowledge-search";
import { SourceList, type SourceView } from "./source-list";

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
  const rows = await withTenant(tenant, (db, tx) => listKnowledgeSources(db, tx));
  const sources: SourceView[] = rows.map((s) => ({
    id: s.id,
    type: s.type,
    title: s.title,
    url: s.url,
    status: s.status,
    error: s.error,
    chunkCount: s.chunkCount,
    preview: s.preview,
  }));
  const hasReady = sources.some((s) => s.status === "ready");

  return (
    <WizardShell step="knowledge" title={t("title")} description={t("description")}>
      <AddSource />
      <SourceList sources={sources} />
      {hasReady && <KnowledgeSearch />}
      {sources.length > 0 && (
        <Link href="/dashboard" className={buttonVariants({ size: "lg", className: "justify-self-start" })}>
          {t("continue")}
        </Link>
      )}
    </WizardShell>
  );
}
