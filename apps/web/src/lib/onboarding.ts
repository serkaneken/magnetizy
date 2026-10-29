import "server-only";
import { withTenant } from "@ai-asistan/db";
import {
  canOpenStep,
  getOnboardingProgress,
  nextOnboardingStep,
  type OnboardingStep,
} from "@ai-asistan/engines/onboarding";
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

/** Where each wizard step lives once setup is finished. */
export const SETTINGS_PATHS: Record<OnboardingStep, string> = {
  sector: "/settings/sector",
  details: "/settings/business",
  knowledge: "/settings/knowledge",
  test: "/settings/test",
  channel: "/settings/channel",
};

/**
 * Guards a wizard page: managers only, and no skipping ahead of the next unfinished step.
 * After setup the wizard is closed; its pages send the owner to the matching settings page.
 */
export async function requireWizardStep(step: OnboardingStep) {
  const org = await requireOrganizationManager();
  const progress = await withTenant(org.tenant, (db) => getOnboardingProgress(db));
  const locale = await getLocale();
  if (nextOnboardingStep(progress) === null) return redirect({ href: SETTINGS_PATHS[step], locale });
  if (!canOpenStep(step, progress)) return redirect({ href: "/dashboard", locale });
  return { ...org, progress };
}
