import { withTenant } from "@ai-asistan/db";
import { listKnowledgeGaps } from "@ai-asistan/engines/knowledge";
import { Suspense } from "react";
import { SettingsShell } from "@/components/settings-shell";
import { loadKnowledgeSources } from "@/lib/setup-data";
import { requireOrganizationManager } from "@/lib/session";
import { AddSource } from "../../onboarding/knowledge/add-source";
import { KnowledgeGaps } from "../../onboarding/knowledge/knowledge-gaps";
import { KnowledgeSearch } from "../../onboarding/knowledge/knowledge-search";
import { SourceList } from "../../onboarding/knowledge/source-list";

export default function KnowledgeSettingsPage() {
  return (
    <Suspense>
      <KnowledgeSettings />
    </Suspense>
  );
}

async function KnowledgeSettings() {
  const { tenant } = await requireOrganizationManager();
  const sources = await loadKnowledgeSources(tenant);
  const gaps = await withTenant(tenant, (db) => listKnowledgeGaps(db));
  return (
    <SettingsShell tab="knowledge">
      <KnowledgeGaps gaps={gaps} />
      <AddSource />
      <SourceList sources={sources} />
      {sources.some((s) => s.status === "ready") && <KnowledgeSearch />}
    </SettingsShell>
  );
}
