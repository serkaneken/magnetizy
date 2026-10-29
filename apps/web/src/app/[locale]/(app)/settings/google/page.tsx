import { withTenant } from "@ai-asistan/db";
import { businessProfiles } from "@ai-asistan/db/schema";
import { readGoogleProfile } from "@ai-asistan/engines/growth";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { Suspense } from "react";
import { SettingsShell } from "@/components/settings-shell";
import { requireOrganizationManager } from "@/lib/session";
import { GoogleListing } from "./google-listing";

export default function GoogleSettingsPage() {
  return (
    <Suspense>
      <GoogleSettings />
    </Suspense>
  );
}

async function GoogleSettings() {
  const { tenant } = await requireOrganizationManager();
  const { profile, location } = await withTenant(tenant, async (db) => ({
    profile: (await db.select(businessProfiles))[0] ?? null,
    location: await getPrimaryLocation(db),
  }));
  const snapshot = readGoogleProfile(profile?.googleProfile);
  return (
    <SettingsShell tab="google">
      <GoogleListing
        connectedName={snapshot?.name ?? null}
        defaultName={profile?.displayName ?? ""}
        defaultArea={[location?.city].filter(Boolean).join(" ") || ""}
      />
    </SettingsShell>
  );
}
