import { withTenant } from "@ai-asistan/db";
import {
  formatAppointmentTime,
  formatPrice,
  getReferralProgram,
  listAppointments,
  listToMark,
  referralBadges,
} from "@ai-asistan/engines/messaging";
import { locations } from "@ai-asistan/db/schema";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { pushConfig } from "@ai-asistan/engines/notifications";
import { PushToggle } from "@/components/push-toggle";
import { requireOrganization } from "@/lib/session";
import { AutoRefresh } from "../inbox/auto-refresh";
import { AppointmentCard, type AppointmentView } from "./appointment-card";
import { AttendanceRow, type AttendanceView } from "./attendance";
import { UpcomingTable, type UpcomingRow } from "./upcoming-table";

export default function AppointmentsPage() {
  return (
    <Suspense>
      <Appointments />
    </Suspense>
  );
}

async function Appointments() {
  const t = await getTranslations("Appointments");
  const locale = (await getLocale()) === "en" ? "en" : "tr";
  const { tenant } = await requireOrganization();
  const push = pushConfig();
  const { items, program, toMark, markBadges, places } = await withTenant(tenant, async (db) => {
    const past = await listToMark(db);
    return {
      items: await listAppointments(db),
      program: await getReferralProgram(db),
      toMark: past,
      markBadges: await referralBadges(db, [...new Set(past.map((a) => a.contactId))]),
      places: await db.select(locations),
    };
  });
  const timezoneOf = new Map(places.map((p) => [p.id, p.timezone]));
  // Location names only matter to businesses with more than one location
  const multiLocation = new Set(items.map((i) => i.locationName)).size > 1;
  const views: AppointmentView[] = items.map((a) => ({
    id: a.id,
    status: a.status,
    customerName: a.customerName,
    phone: a.phone,
    serviceSummary: a.serviceSummary,
    when: formatAppointmentTime(a.startsAt, a.timezone, locale),
    value: a.valueMinor === null ? null : formatPrice(a.valueMinor, "TRY"),
    locationName: multiLocation ? a.locationName : null,
    conversationId: a.conversationId,
    fromWeb: a.channel === "webchat",
    isAfterHours: a.isAfterHours,
    expired: a.expired,
    replaces: a.replaces ? formatAppointmentTime(a.replaces, a.timezone, locale) : null,
    referredBy: a.referredBy,
    friendReward: a.referredBy ? (program?.friendReward ?? null) : null,
    rewardsDue: a.rewardsDue,
    referrerReward: program?.referrerReward ?? null,
  }));
  const pending = views.filter((v) => v.status === "pending");
  // Confirmed appointments as an agenda, in each location's own timezone
  const dayFormat = (tz: string) =>
    new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", {
      timeZone: tz,
      day: "numeric",
      month: "long",
      weekday: "long",
    });
  const timeFormat = (tz: string) =>
    new Intl.DateTimeFormat(locale === "tr" ? "tr-TR" : "en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  const upcoming: UpcomingRow[] = items
    .filter((a) => a.status === "confirmed")
    .map((a) => ({
      id: a.id,
      day: dayFormat(a.timezone).format(a.startsAt),
      time: timeFormat(a.timezone).format(a.startsAt),
      service: a.serviceSummary,
      customerName: a.customerName,
      phone: a.phone,
      value: a.valueMinor === null ? null : formatPrice(a.valueMinor, "TRY"),
      locationName: multiLocation ? a.locationName : null,
      conversationId: a.conversationId,
      gift: a.referredBy
        ? t("table.giftReferred", { name: a.referredBy, reward: program?.friendReward ?? "" })
        : a.rewardsDue.length && program
          ? t("table.giftReward", { reward: program.referrerReward })
          : null,
    }));
  const attendance: AttendanceView[] = toMark.map((a) => ({
    id: a.id,
    when: formatAppointmentTime(a.startsAt, timezoneOf.get(a.locationId) ?? "Europe/Istanbul", locale),
    serviceSummary: a.serviceSummary ?? "",
    customerName: a.customerName ?? "",
    referredBy: markBadges.referredBy.get(a.contactId) ?? null,
    rewardsDue: markBadges.rewardsDue.get(a.contactId) ?? [],
    referrerReward: program?.referrerReward ?? null,
  }));

  return (
    <div className="grid gap-6">
      <AutoRefresh seconds={15} />
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      {push && <PushToggle publicKey={push.publicKey} />}
      <section className="grid gap-2">
        <h2 className="font-medium">{t("pendingTitle", { count: pending.length })}</h2>
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("nonePending")}</p>
        ) : (
          <ul className="grid gap-3">
            {pending.map((item) => (
              <AppointmentCard key={item.id} item={item} />
            ))}
          </ul>
        )}
      </section>
      {attendance.length > 0 && (
        <section className="grid gap-2">
          <div>
            <h2 className="font-medium">{t("attendance.title", { count: attendance.length })}</h2>
            <p className="text-sm text-muted-foreground">{t("attendance.hint")}</p>
          </div>
          <ul className="divide-y overflow-hidden rounded-2xl bg-background ring-1 ring-foreground/10">
            {attendance.map((item) => (
              <AttendanceRow key={item.id} item={item} />
            ))}
          </ul>
        </section>
      )}
      {upcoming.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-medium">{t("upcomingTitle")}</h2>
          <UpcomingTable rows={upcoming} />
        </section>
      )}
    </div>
  );
}
