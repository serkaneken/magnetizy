import "server-only";
import { withTenant } from "@ai-asistan/db";
import { canOpenStep, getOnboardingProgress, type OnboardingStep } from "@ai-asistan/engines/onboarding";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { requireOrganizationManager } from "./session";

/** Wizard steps that have a screen; the rest show as "coming soon" on the dashboard. */
export const STEP_PATHS: Partial<Record<OnboardingStep, string>> = {
  sector: "/onboarding/sector",
  details: "/onboarding/details",
  knowledge: "/onboarding/knowledge",
  test: "/onboarding/test",
  channel: "/onboarding/channel",
};

/** Guards a wizard page: managers only, and no skipping ahead of the next unfinished step. */
export async function requireWizardStep(step: OnboardingStep) {
  const org = await requireOrganizationManager();
  const progress = await withTenant(org.tenant, (db) => getOnboardingProgress(db));
  if (!canOpenStep(step, progress)) return redirect({ href: "/dashboard", locale: await getLocale() });
  return { ...org, progress };
}
