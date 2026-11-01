import { withTenant } from "@ai-asistan/db";
import { businessProfiles } from "@ai-asistan/db/schema";
import { googleReviewUrl } from "@ai-asistan/engines/growth";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ReviewPoster } from "@/components/review-poster";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { appUrl, loadWebchatKey } from "@/lib/setup-data";
import { requireOrganizationManager } from "@/lib/session";

export default function PosterPage() {
  return (
    <Suspense>
      <Poster />
    </Suspense>
  );
}

async function Poster() {
  const t = await getTranslations("Poster");
  const locale = await getLocale();
  const { tenant } = await requireOrganizationManager();
  const profile = await withTenant(tenant, async (db) => (await db.select(businessProfiles))[0] ?? null);

  // The review link needs the business's own Google listing
  if (!profile?.googlePlaceId) {
    return (
      <div className="mx-auto grid max-w-md gap-4 p-6 text-center">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("needsGoogle")}</p>
        <Link href="/settings/google" className={buttonVariants({ className: "justify-self-center" })}>
          {t("connectGoogle")}
        </Link>
      </div>
    );
  }
  const key = await loadWebchatKey(tenant);
  return (
    <ReviewPoster
      businessName={profile.displayName}
      reviewUrl={googleReviewUrl(profile.googlePlaceId)}
      chatUrl={key ? `${appUrl()}/${locale}/c/${key}` : null}
      brandColor={profile.brandColor}
    />
  );
}
