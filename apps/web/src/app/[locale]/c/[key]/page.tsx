import { resolveChannelRoute } from "@ai-asistan/db";
import {
  formatAppointmentTime,
  formatPrice,
  isOpenAt,
  loadOpenSlot,
  loadPublicPage,
  loadReferrer,
  localTime,
  webchatKeySchema,
} from "@ai-asistan/engines/messaging";
import { brandForeground } from "@ai-asistan/engines/founder";
import { WEEKDAYS } from "@ai-asistan/engines/onboarding/schemas";
import type { CSSProperties } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BookButton, BookingForm, type BookingSlot } from "./booking-form";
import { FloatingChat, OpenChatButton } from "./floating-chat";
import { PublicChat } from "./public-chat";

type Params = Promise<{ key: string }>;
type SearchParams = Promise<{ embed?: string; slot?: string; ref?: string }>;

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
  const { embed, slot: slotId, ref } = await searchParams;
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
        <PublicChat
          chatKey={key}
          businessName={page.businessName}
          compact
          book={page.catalog.length > 0 ? { href: `/${await getLocale()}/c/${key}#randevu` } : undefined}
        />
      </div>
    );
  }

  const t = await getTranslations("PublicChat");
  const locale = (await getLocale()) === "en" ? "en" : "tr";
  const { location } = page;
  const now = new Date();
  const local = localTime(location.timezone, now);
  // An open slot's link: that one free time is offered first
  const openSlot = slotId ? await loadOpenSlot(route, slotId, now) : null;
  // A customer's "bring a friend" link: the friend's reward is offered with the form
  const referrer = ref ? await loadReferrer(route, ref) : null;
  const invite = referrer && ref ? { code: ref, ...referrer } : null;
  const slot: BookingSlot | null = openSlot && {
    id: openSlot.id,
    serviceId: openSlot.serviceId,
    serviceName: openSlot.serviceName,
    price: openSlot.priceMinor === null ? null : formatPrice(openSlot.priceMinor, openSlot.currency),
    when: formatAppointmentTime(openSlot.startsAt, location.timezone, locale),
    state: openSlot.state,
  };
  const open = isOpenAt(location.workingHours, local.weekday, local.time);
  const address = [location.address, location.city].filter(Boolean).join(", ");
  const mapsUrl = address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
    : null;
  const telUrl = location.phone ? `tel:${location.phone.replace(/[^\d+]/g, "")}` : null;
  const section = "mx-auto w-full max-w-5xl px-4 sm:px-6";

  return (
    // A one-page website for businesses without one, in their own color, with the assistant built in
    <div className="flex flex-1 flex-col" style={brand}>
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className={`${section} flex h-14 items-center justify-between gap-3`}>
          <span className="truncate font-semibold">{page.businessName}</span>
          <OpenChatButton className="rounded-full bg-brand px-4 py-1.5 text-sm font-medium text-brand-foreground">
            {t("writeNow")}
          </OpenChatButton>
        </div>
      </header>

      <section className="bg-brand text-brand-foreground">
        <div className={`${section} grid gap-5 py-16 sm:py-24`}>
          {page.sector && (
            <p className="text-sm font-medium tracking-wide uppercase opacity-80">{page.sector}</p>
          )}
          <h1 className="text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-6xl">
            {page.businessName}
          </h1>
          {page.about && <p className="max-w-2xl text-lg text-pretty opacity-90 sm:text-xl">{page.about}</p>}
          {open !== null && (
            <p className="flex w-fit items-center gap-2 rounded-full bg-brand-foreground/15 px-3 py-1 text-sm">
              <span
                className={
                  open ? "size-2 rounded-full bg-emerald-400" : "size-2 rounded-full bg-current opacity-60"
                }
              />
              {open ? t("openNow") : t("closedNow")}
            </p>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            {page.catalog.length > 0 && (
              <BookButton className="rounded-full bg-brand-foreground px-5 py-2.5 font-medium text-brand">
                📅 {t("book")}
              </BookButton>
            )}
            <OpenChatButton className="rounded-full px-5 py-2.5 font-medium ring-1 ring-brand-foreground/50">
              💬 {t("writeNow")}
            </OpenChatButton>
            {telUrl && (
              <a
                href={telUrl}
                className="rounded-full px-5 py-2.5 font-medium ring-1 ring-brand-foreground/50"
              >
                📞 {t("call")}
              </a>
            )}
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full px-5 py-2.5 font-medium ring-1 ring-brand-foreground/50"
              >
                📍 {t("directions")}
              </a>
            )}
          </div>
        </div>
      </section>

      {page.catalog.length > 0 && (
        <section className={`${section} py-14`}>
          <BookingForm
            chatKey={key}
            services={page.catalog.map((item) => ({
              id: item.id,
              name: item.name,
              price: item.priceMinor === null ? null : formatPrice(item.priceMinor, item.currency),
            }))}
            hours={location.workingHours}
            today={local.date}
            nowTime={local.time}
            slot={slot}
            invite={invite}
          />
        </section>
      )}

      {page.catalog.length > 0 && (
        <section className={`${section} grid gap-6 border-t py-14`}>
          <div className="grid gap-1">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("services")}</h2>
            <p className="text-muted-foreground">{t("servicesSubtitle")}</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="services">
            {page.catalog.map((item) => (
              <li
                key={item.id}
                className="grid content-between gap-4 rounded-2xl p-5 ring-1 ring-foreground/10"
              >
                <div className="grid gap-1">
                  <h3 className="text-lg font-medium">{item.name}</h3>
                  {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
                  {item.durationMinutes && (
                    <p className="text-sm text-muted-foreground">
                      ⏱ {t("minutes", { count: item.durationMinutes })}
                    </p>
                  )}
                </div>
                <p className="text-xl font-semibold text-brand tabular-nums">
                  {item.priceMinor === null
                    ? t("priceOnRequest")
                    : item.priceMaxMinor
                      ? `${formatPrice(item.priceMinor, item.currency)} – ${formatPrice(item.priceMaxMinor, item.currency)}`
                      : formatPrice(item.priceMinor, item.currency)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="border-t bg-muted/40">
        <div className={`${section} grid gap-10 py-14 md:grid-cols-2`}>
          {location.workingHours && (
            <div className="grid content-start gap-4">
              <div className="grid gap-1">
                <h2 className="text-2xl font-semibold tracking-tight">{t("hours")}</h2>
                <p className="text-sm text-muted-foreground">{t("hoursSubtitle")}</p>
              </div>
              <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
                {WEEKDAYS.map((day) => {
                  const slots = location.workingHours?.[day] ?? [];
                  const today = day === local.weekday;
                  return (
                    <div key={day} className={today ? "contents font-semibold text-brand" : "contents"}>
                      <dt>{t(`days.${day}`)}</dt>
                      <dd className="text-right tabular-nums">
                        {slots.length ? slots.map((s) => `${s.open}–${s.close}`).join(", ") : t("closed")}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>
          )}
          {(address || location.phone) && (
            <div className="grid content-start gap-4">
              <h2 className="text-2xl font-semibold tracking-tight">{t("location")}</h2>
              <div className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
                {address && <p>{address}</p>}
                {location.phone && <p className="text-muted-foreground">{location.phone}</p>}
                {address && (
                  // Keyless Google Maps embed of the address
                  <iframe
                    title={t("location")}
                    src={`https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed`}
                    className="h-48 w-full rounded-xl border-0"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-full px-4 py-1.5 text-sm ring-1 ring-foreground/15 hover:bg-muted"
                    >
                      📍 {t("directions")}
                    </a>
                  )}
                  {telUrl && (
                    <a
                      href={telUrl}
                      className="rounded-full px-4 py-1.5 text-sm ring-1 ring-foreground/15 hover:bg-muted"
                    >
                      📞 {t("call")}
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <footer className="border-t">
        <div className={`${section} flex flex-wrap justify-between gap-2 py-6 text-sm text-muted-foreground`}>
          <span>© {page.businessName}</span>
          <span>{t("poweredBy")}</span>
        </div>
      </footer>

      <FloatingChat chatKey={key} businessName={page.businessName} canBook={page.catalog.length > 0} />
    </div>
  );
}
