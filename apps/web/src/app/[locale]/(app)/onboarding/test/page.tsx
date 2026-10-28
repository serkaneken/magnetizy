import { withTenant } from "@ai-asistan/db";
import { listChatMessages } from "@ai-asistan/engines/messaging";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { conversations } from "@ai-asistan/db/schema";
import { and, eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
import { TestChat } from "./test-chat";

export default function TestChatPage() {
  return (
    <Suspense>
      <TestStep />
    </Suspense>
  );
}

async function TestStep() {
  const t = await getTranslations("TestChat");
  const { tenant } = await requireWizardStep("test");
  // Read only: the test conversation is created by the first message, not by visiting the page
  const initial = await withTenant(tenant, async (db) => {
    const location = await getPrimaryLocation(db);
    if (!location) return [];
    const existing = await db.select(
      conversations,
      and(eq(conversations.isTest, true), eq(conversations.locationId, location.id)),
    );
    const latest = existing.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    return latest ? listChatMessages(db, latest.id) : [];
  });

  return (
    <WizardShell step="test" title={t("title")} description={t("description")}>
      <TestChat initial={initial} />
    </WizardShell>
  );
}
