import { getDb, withTenant } from "@ai-asistan/db";
import {
  businessProfiles,
  catalogItems,
  channelConnections,
  locations,
  sectorTemplates,
} from "@ai-asistan/db/schema";
import { profileForSector } from "@ai-asistan/engines/growth/sleeping";
import {
  formatAppointmentTime,
  formatPrice,
  listOpenSlots,
  localTime,
  openSlotResults,
} from "@ai-asistan/engines/messaging";
import { cn } from "cn";
import { eq } from "drizzle-orm";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireOrganization } from "@/lib/session";
import { appUrl } from "@/lib/setup-data";
import { SlotForm } from "./slot-form";
import { SlotInvite, SlotShare, type ShareableSlot } from "./slot-share";

export default function OpenSlotsPage() {
  return (
    <Suspense>
      <OpenSlots />
    </Suspense>
  );
}

const RESULTS_DAYS = 30;

function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const STATE_STYLE = {
  open: "bg-muted text-muted-foreground",
  requested: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  booked: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
} as const;

/**
 * "Fill a free time": the owner opens a time, shares its link (WhatsApp status, a chat, or
 * invitations to sleeping customers), the first customer to ask takes it, the owner confirms.
 */
async function OpenSlots() {
  const t = await getTranslations("OpenSlots");
  const locale = (await getLocale()) === "en" ? "en" : "tr";
  const { tenant } = await requireOrganization();
  const now = new Date();
  const data = await withTenant(tenant, async (db) => ({
    profile: (await db.select(businessProfiles))[0] ?? null,
    places: await db.select(locations),
    items: await db.select(catalogItems),
    chats: await db.select(channelConnections, eq(channelConnections.channel, "webchat")),
    slots: await listOpenSlots(db, now),
    results: await openSlotResults(db, new Date(now.getTime() - RESULTS_DAYS * 86_400_000)),
  }));
  const [template] = data.profile?.sectorTemplateId
    ? await getDb()
        .select({ sector: sectorTemplates.sector })
        .from(sectorTemplates)
        .where(eq(sectorTemplates.id, data.profile.sectorTemplateId))
    : [];
  const businessName = data.profile?.displayName ?? "";
  const places = data.places.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const today = localTime(places[0]?.timezone ?? "Europe/Istanbul", now).date;
  const chatKey = new Map(
    data.chats.filter((c) => c.status === "active").map((c) => [c.locationId, c.externalId]),
  );

  const slots = data.slots.map((s) => {
    const key = chatKey.get(s.locationId);
    return {
      ...s,
      when: formatAppointmentTime(s.startsAt, s.timezone, locale),
      price: s.priceMinor === null ? null : formatPrice(s.priceMinor, "TRY"),
      link: key ? `${appUrl()}/${locale}/c/${key}?slot=${s.id}` : null,
    };
  });
  const shareable: ShareableSlot[] = slots
    .filter((s) => s.state === "open" && s.link)
    .map((s) => ({ id: s.id, when: s.when, serviceName: s.serviceName, link: s.link! }));
  // Without a business page there is nowhere for the link to lead
  const hasPage = places.some((p) => chatKey.has(p.id));

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>

      {data.results.appointments > 0 && (
        <p
          className="rounded-2xl bg-brand p-5 text-lg font-medium text-brand-foreground"
          data-testid="slot-results"
        >
          💰{" "}
          {t("results", {
            days: RESULTS_DAYS,
            count: data.results.appointments,
            value: formatPrice(data.results.valueMinor, "TRY"),
          })}
        </p>
      )}

      {!hasPage ? (
        <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
          <p>{t("needsPage")}</p>
          <Link href="/settings/channel" className={buttonVariants({ className: "justify-self-start" })}>
            {t("needsPageCta")}
          </Link>
        </section>
      ) : data.items.length === 0 ? (
        <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
          <p>{t("needsServices")}</p>
          <Link href="/settings" className={buttonVariants({ className: "justify-self-start" })}>
            {t("needsServicesCta")}
          </Link>
        </section>
      ) : (
        <section className="grid gap-4 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
          <h2 className="font-medium">{t("newTitle")}</h2>
          <SlotForm
            services={data.items.map((i) => ({
              id: i.id,
              name: i.name,
              price: i.priceMinor === null ? null : formatPrice(i.priceMinor, i.currency),
              locationId: i.locationId,
            }))}
            locations={places.filter((p) => chatKey.has(p.id)).map((p) => ({ id: p.id, name: p.name }))}
            today={today}
            tomorrow={nextDay(today)}
          />
        </section>
      )}

      {slots.length > 0 && (
        <section className="grid gap-3">
          <h2 className="font-medium">{t("listTitle")}</h2>
          <ul className="grid gap-3">
            {slots.map((s) => (
              <li
                key={s.id}
                className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10"
                data-testid="open-slot"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-lg font-semibold">{s.when}</p>
                    <p className="text-sm text-muted-foreground">
                      {s.serviceName}
                      {s.price && <> · {s.price}</>}
                    </p>
                  </div>
                  <span
                    className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", STATE_STYLE[s.state])}
                  >
                    {t(`states.${s.state}`, { name: s.customerName ?? "" })}
                  </span>
                </div>
                {s.state === "requested" ? (
                  <Link href="/appointments" className={buttonVariants({ className: "justify-self-start" })}>
                    {t("confirmCta")}
                  </Link>
                ) : s.state === "open" && s.link ? (
                  <SlotShare
                    slot={{ id: s.id, when: s.when, serviceName: s.serviceName, link: s.link }}
                    businessName={businessName}
                    canClose
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {shareable.length > 0 && (
        <section className="grid gap-4 rounded-2xl bg-brand/5 p-5 ring-1 ring-brand/20">
          <div>
            <h2 className="font-medium">💤 {t("inviteTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("inviteHint")}</p>
          </div>
          <SlotInvite
            slots={shareable}
            businessName={businessName}
            defaultProfile={profileForSector(template?.sector)}
          />
          <p className="text-xs text-muted-foreground">{t("consent")}</p>
        </section>
      )}
    </div>
  );
}
