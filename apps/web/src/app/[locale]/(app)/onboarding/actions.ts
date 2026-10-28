"use server";

import { withTenant } from "@ai-asistan/db";
import {
  businessDetailsSchema,
  chooseSector,
  invalidSections,
  OnboardingError,
  saveBusinessDetails,
} from "@ai-asistan/engines/onboarding";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { requireOrganizationManager } from "@/lib/session";

export type WizardActionState = { error: "invalid" | "templateNotSelectable"; sections?: string[] } | null;

const localeSchema = z.enum(LOCALES);
const chooseSectorInput = z.object({ templateId: z.uuid() });

// Server Actions can't read the route's locale; the client binds it as the first argument
export async function chooseSectorAction(
  rawLocale: string,
  _prev: WizardActionState,
  formData: FormData,
): Promise<WizardActionState> {
  const locale = localeSchema.parse(rawLocale);
  const { tenant, organization } = await requireOrganizationManager(locale);
  const parsed = chooseSectorInput.safeParse({ templateId: formData.get("templateId") });
  if (!parsed.success) return { error: "templateNotSelectable" };

  try {
    await withTenant(tenant, (db, tx) =>
      chooseSector(db, tx, { templateId: parsed.data.templateId, displayName: organization.name }),
    );
  } catch (e) {
    if (e instanceof OnboardingError) return { error: "templateNotSelectable" };
    throw e;
  }
  return redirect({ href: "/onboarding/details", locale });
}

/** Takes the form state as an object: hours and the service list don't map well onto flat FormData. */
export async function saveDetailsAction(rawLocale: string, input: unknown): Promise<WizardActionState> {
  const locale = localeSchema.parse(rawLocale);
  const { tenant } = await requireOrganizationManager(locale);
  const parsed = businessDetailsSchema.safeParse(input);
  if (!parsed.success) return { error: "invalid", sections: invalidSections(parsed.error) };

  await withTenant(tenant, (db) => saveBusinessDetails(db, parsed.data));
  return redirect({ href: "/dashboard", locale });
}
