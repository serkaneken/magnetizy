import { withTenant } from "@ai-asistan/db";
import {
  DEFAULT_WORKING_HOURS,
  fromWeeklyHours,
  getBusinessProfile,
  getPrimaryLocation,
  listOrganizationCatalog,
  TONES,
  type BusinessDetailsInput,
  type Tone,
} from "@ai-asistan/engines/onboarding";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { WizardShell } from "@/components/wizard-shell";
import { requireWizardStep } from "@/lib/onboarding";
import { DetailsForm } from "./details-form";

export default function DetailsPage() {
  return (
    <Suspense>
      <DetailsStep />
    </Suspense>
  );
}

/** Minor units back to what a Turkish user would type: 125050 -> "1250,50". */
function formatMinor(minor: number | null): string {
  if (minor === null) return "";
  const whole = Math.trunc(minor / 100);
  const cents = minor % 100;
  return cents ? `${whole},${String(cents).padStart(2, "0")}` : String(whole);
}

async function DetailsStep() {
  const t = await getTranslations("Wizard");
  const { tenant } = await requireWizardStep("details");
  const { location, profile, catalog } = await withTenant(tenant, async (db) => ({
    location: await getPrimaryLocation(db),
    profile: await getBusinessProfile(db),
    catalog: await listOrganizationCatalog(db),
  }));

  const initial: BusinessDetailsInput = {
    address: location?.address ?? "",
    city: location?.city ?? "",
    phone: location?.phone ?? profile?.phone ?? "",
    tone: TONES.includes(profile?.tone as Tone) ? (profile?.tone as Tone) : "friendly",
    workingHours: location?.workingHours ? fromWeeklyHours(location.workingHours) : DEFAULT_WORKING_HOURS,
    services: catalog.length
      ? catalog.map((c) => ({
          name: c.name,
          price: formatMinor(c.priceMinor),
          durationMinutes: c.durationMinutes,
        }))
      : [{ name: "", price: "", durationMinutes: null }],
  };

  return (
    <WizardShell step="details" title={t("detailsTitle")} description={t("detailsDescription")}>
      <DetailsForm initial={initial} />
    </WizardShell>
  );
}
