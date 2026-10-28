import { resolveChannelRoute } from "@ai-asistan/db";
import {
  formatPrice,
  isOpenAt,
  loadPublicPage,
  localTime,
  webchatKeySchema,
} from "@ai-asistan/engines/messaging";
import { brandForeground } from "@ai-asistan/engines/founder";
import { WEEKDAYS } from "@ai-asistan/engines/onboarding/schemas";
import type { CSSProperties } from "react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PublicChat } from "./public-chat";

type Params = Promise<{ key: string }>;
type SearchParams = Promise<{ embed?: string }>;

/**
 * Public business page with the assistant built in. Businesses without a website share this
 * link; with ?embed=1 it is only the chat, loaded inside the widget's iframe on other sites.
 */
export default function PublicBusinessPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    <Suspense>
      <BusinessPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function BusinessPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { key } = await params;
  const { embed } = await searchParams;
  if (!webchatKeySchema.safeParse(key).success) notFound();
  const route = await resolveChannelRoute("webchat", key);
  if (!route || route.status !== "active") notFound();
  const page = await loadPublicPage(route);
  if (!page) notFound();

  // The business's own color replaces ours on its page and chat
  const brand = page.brandColor
    ? ({
        "--brand": page.brandColor,
        "--brand-foreground": brandForeground(page.brandColor),
      } as CSSProperties)
    : undefined;

  if (embed === "1") {
    return (
      <div className="h-dvh" style={brand}>
        <PublicChat chatKey={key} businessName={page.businessName} compact />
      </div>
    );
  }

  const t = await getTranslations("PublicChat");
  const { location } = page;
  const local = localTime(location.timezone, new Date());
  const open = isOpenAt(location.workingHours, local.weekday, local.time);
  const address = [location.address, location.city].filter(Boolean).join(", ");

  return (
    <main className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-10 lg:grid-cols-[1fr_24rem]" style={brand}>
      <div className="grid content-start gap-8">
        <header className="grid gap-2">
          {page.sector && <p className="text-sm font-medium text-brand">{page.sector}</p>}
          <h1 className="text-4xl font-semibold tracking-tight">{page.businessName}</h1>
          {open !== null && (
            <p className="flex items-center gap-2 text-sm">
              <span
                className={open ? "size-2 rounded-full bg-brand" : "size-2 rounded-full bg-muted-foreground"}
              />
              {open ? t("openNow") : t("closedNow")}
            </p>
          )}
          {page.about && <p className="text-muted-foreground">{page.about}</p>}
        </header>

        {(address || location.phone) && (
          <section className="grid gap-3">
            <h2 className="font-medium">{t("contact")}</h2>
            {address && <p className="text-sm">{address}</p>}
            <div className="flex flex-wrap gap-2">
              {address && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg px-3 py-1.5 text-sm ring-1 ring-foreground/15 hover:bg-muted"
                >
                  📍 {t("directions")}
                </a>
              )}
              {location.phone && (
                <a
                  href={`tel:${location.phone.replace(/[^\d+]/g, "")}`}
                  className="rounded-lg px-3 py-1.5 text-sm ring-1 ring-foreground/15 hover:bg-muted"
                >
                  📞 {t("call")} {location.phone}
                </a>
              )}
            </div>
          </section>
        )}

        {location.workingHours && (
          <section className="grid gap-3">
            <h2 className="font-medium">{t("hours")}</h2>
            <dl className="grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
              {WEEKDAYS.map((day) => {
                const slots = location.workingHours?.[day] ?? [];
                return (
                  <div key={day} className={day === local.weekday ? "contents font-medium" : "contents"}>
                    <dt>{t(`days.${day}`)}</dt>
                    <dd className="text-right tabular-nums">
                      {slots.length ? slots.map((s) => `${s.open}–${s.close}`).join(", ") : t("closed")}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        )}

        {page.catalog.length > 0 && (
          <section className="grid gap-3">
            <h2 className="font-medium">{t("services")}</h2>
            <ul className="divide-y rounded-xl ring-1 ring-foreground/10">
              {page.catalog.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                  <span>
                    {item.name}
                    {item.durationMinutes && (
                      <span className="text-muted-foreground"> · {item.durationMinutes} dk</span>
                    )}
                  </span>
                  <span className="font-medium tabular-nums">
                    {item.priceMinor === null
                      ? t("priceOnRequest")
                      : item.priceMaxMinor
                        ? `${formatPrice(item.priceMinor, item.currency)} – ${formatPrice(item.priceMaxMinor, item.currency)}`
                        : formatPrice(item.priceMinor, item.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <PublicChat chatKey={key} businessName={page.businessName} />
      </aside>
    </main>
  );
}
