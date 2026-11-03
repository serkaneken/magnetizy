import { profileForSector } from "@ai-asistan/engines/growth/sleeping";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SleepingReport } from "@/components/sleeping-report";
import { requireFounder } from "@/lib/session";

type SearchParams = Promise<{ sector?: string }>;

/** For a visit: the prospect's own customer list, read on the founder's device, never stored. */
export default function FounderSleepingPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense>
      <FounderSleeping searchParams={searchParams} />
    </Suspense>
  );
}

async function FounderSleeping({ searchParams }: { searchParams: SearchParams }) {
  await requireFounder();
  const t = await getTranslations("Sleeping");
  const { sector } = await searchParams;
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("founderSubtitle")}</p>
      </div>
      <SleepingReport defaultProfile={profileForSector(sector)} />
    </div>
  );
}
