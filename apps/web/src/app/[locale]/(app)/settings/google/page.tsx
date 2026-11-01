import { withTenant } from "@ai-asistan/db";
import { businessProfiles } from "@ai-asistan/db/schema";
import { googleReviewUrl, readGoogleProfile } from "@ai-asistan/engines/growth";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { SettingsShell } from "@/components/settings-shell";
import { requireOrganizationManager } from "@/lib/session";
import { CopyButton } from "../../onboarding/channel/channel-setup";
import { GoogleListing } from "./google-listing";

export default function GoogleSettingsPage() {
  return (
    <Suspense>
      <GoogleSettings />
    </Suspense>
  );
}

async function GoogleSettings() {
  const t = await getTranslations("Poster");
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
      {profile?.googlePlaceId && (
        <section
          className="grid gap-3 rounded-2xl bg-brand/5 p-4 ring-1 ring-brand/30"
          data-testid="review-tools"
        >
          <div>
            <h2 className="font-medium">⭐ {t("settingsTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("settingsHint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/poster" className={buttonVariants()}>
              {t("open")}
            </Link>
            <CopyButton value={googleReviewUrl(profile.googlePlaceId)} />
            <span className="text-xs text-muted-foreground">{t("copyHint")}</span>
          </div>
        </section>
      )}
    </SettingsShell>
  );
}
