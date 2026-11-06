"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { VisitorBooking } from "@ai-asistan/engines/messaging";
import { loadVisitorBookingAction, requestAppointmentAction, type BookingActionResult } from "./actions";
import { visitorId } from "./visitor";

type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
type Hours = Record<Weekday, { open: string; close: string }[]>;

export interface BookingService {
  id: string;
  name: string;
  price: string | null;
}

export interface BookingSlot {
  id: string;
  serviceId: string;
  serviceName: string;
  price: string | null;
  /** "8 Kasım Pazar 11:00" */
  when: string;
  state: "open" | "taken" | "gone";
}

type ErrorCode = Extract<BookingActionResult, { error: string }>["error"];

const BY_UTC_DAY: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const STEP_MINUTES = 30;
const DAYS_AHEAD = 60;
export const BOOKING_SECTION_ID = "randevu";

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Start times on that day in half hours, inside opening hours; null when the hours are unknown. */
function timesOn(hours: Hours | null, date: string, today: string, nowTime: string): string[] | null {
  if (!hours) return null;
  const weekday = BY_UTC_DAY[new Date(`${date}T12:00:00Z`).getUTCDay()] ?? "mon";
  const times: string[] = [];
  for (const slot of hours[weekday] ?? []) {
    for (let m = toMinutes(slot.open); m + STEP_MINUTES <= toMinutes(slot.close); m += STEP_MINUTES) {
      const time = toTime(m);
      if (date > today || time > nowTime) times.push(time);
    }
  }
  return times;
}

export function scrollToBooking() {
  document.getElementById(BOOKING_SECTION_ID)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function BookButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={scrollToBooking}>
      {children}
    </button>
  );
}

/**
 * The business's own booking form: pick a service and a time inside opening hours, leave a name
 * and phone. An open slot's link shows that one time first. No assistant involved; the owner
 * confirms every request.
 */
export function BookingForm({
  chatKey,
  services,
  hours,
  today,
  nowTime,
  slot,
  invite,
}: {
  chatKey: string;
  services: BookingService[];
  hours: Hours | null;
  /** The location's local date and time now, from the server */
  today: string;
  nowTime: string;
  slot: BookingSlot | null;
  /** Came through a customer's "bring a friend" link */
  invite: { code: string; firstName: string; friendReward: string } | null;
}) {
  const t = useTranslations("Booking");
  const locale = useLocale();
  const [visitor, setVisitor] = useState<string | null>(null);
  const [existing, setExisting] = useState<VisitorBooking | null>(null);
  const slotOpen = slot?.state === "open";
  const [mode, setMode] = useState<"slot" | "form">(slotOpen ? "slot" : "form");
  const [serviceId, setServiceId] = useState(slot?.serviceId ?? services[0]?.id ?? "");
  const firstDay = (timesOn(hours, today, today, nowTime)?.length ?? 1) > 0 ? today : addDays(today, 1);
  const [date, setDate] = useState(firstDay);
  const [time, setTime] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState<{ summary: string; when: string } | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const section = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = visitorId();
    // Deferred so the visitor id is not a synchronous state update in the effect
    queueMicrotask(() => setVisitor(id));
    loadVisitorBookingAction(chatKey, id, locale).then(setExisting, () => {});
    // An open slot's link lands on the offer, not the top of the page
    if (slot || invite) section.current?.scrollIntoView({ block: "start" });
  }, [chatKey, locale, slot, invite]);

  const times = useMemo(() => timesOn(hours, date, today, nowTime), [hours, date, today, nowTime]);
  const chosenTime = times && !times.includes(time) ? (times[0] ?? "") : time;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!visitor) return;
    setError(null);
    const form = {
      serviceId: mode === "slot" && slot ? slot.serviceId : serviceId,
      startsAt: `${date} ${chosenTime}`,
      name,
      phone,
      slotId: mode === "slot" && slot ? slot.id : null,
      refCode: invite?.code ?? null,
    };
    startTransition(async () => {
      const result = await requestAppointmentAction(chatKey, visitor, locale, form);
      if ("ok" in result) {
        setDone(result);
        setExisting({ status: "pending", summary: result.summary, when: result.when, referral: null });
      } else {
        setError(result.error);
        // Somebody took the slot first: offer the regular form right away
        if (result.error === "slot_taken" || result.error === "slot_gone") setMode("form");
      }
    });
  }

  const contactFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor="booking-name">{t("name")}</Label>
        <Input
          id="booking-name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="booking-phone">{t("phone")}</Label>
        <Input
          id="booking-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="05xx xxx xx xx"
          required
          minLength={10}
          maxLength={20}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
      </div>
    </div>
  );

  return (
    <div ref={section} id={BOOKING_SECTION_ID} className="grid scroll-mt-20 gap-4" data-testid="booking">
      <div className="grid gap-1">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">📅 {t("title")}</h2>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>

      {existing && !done && (
        <p className="rounded-xl bg-brand/10 p-4 text-sm" data-testid="booking-existing">
          {t(existing.status === "confirmed" ? "existingConfirmed" : "existingPending", {
            summary: existing.summary,
            when: existing.when,
          })}
        </p>
      )}
      {existing?.referral && <ReferralShare chatKey={chatKey} referral={existing.referral} />}
      {invite && !done && (
        <p className="rounded-xl bg-amber-400/20 p-4 font-medium" data-testid="booking-invite">
          🎁 {t("invited", { name: invite.firstName, reward: invite.friendReward })}
        </p>
      )}

      {done ? (
        <div
          className="grid gap-3 rounded-2xl bg-brand/10 p-5 ring-1 ring-brand/30"
          role="status"
          data-testid="booking-done"
        >
          <p className="text-lg font-medium">✓ {t("done", done)}</p>
          <p className="text-sm text-muted-foreground">{t("doneHint")}</p>
          <Button variant="outline" className="justify-self-start" onClick={() => setDone(null)}>
            {t("again")}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={submit}
          className="grid gap-4 rounded-2xl bg-background p-5 ring-1 ring-foreground/10"
        >
          {slot && mode === "slot" ? (
            <div
              className="grid gap-1 rounded-xl bg-brand p-4 text-brand-foreground"
              data-testid="booking-slot"
            >
              <p className="text-sm opacity-85">🎯 {t("slotTitle")}</p>
              <p className="text-xl font-semibold">
                {slot.serviceName} · {slot.when}
              </p>
              {slot.price && <p className="text-sm opacity-85">{slot.price}</p>}
            </div>
          ) : (
            <>
              {slot && !slotOpen && !error && (
                <p className="rounded-lg bg-amber-500/10 p-3 text-sm" role="status">
                  {t(slot.state === "taken" ? "errors.slot_taken" : "errors.slot_gone")}
                </p>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="booking-service">{t("service")}</Label>
                <select
                  id="booking-service"
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.price ? `${s.name} · ${s.price}` : s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="booking-date">{t("date")}</Label>
                  <Input
                    id="booking-date"
                    type="date"
                    required
                    min={today}
                    max={addDays(today, DAYS_AHEAD)}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="booking-time">{t("time")}</Label>
                  {times === null ? (
                    <Input
                      id="booking-time"
                      type="time"
                      required
                      step={STEP_MINUTES * 60}
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                    />
                  ) : times.length ? (
                    <select
                      id="booking-time"
                      value={chosenTime}
                      onChange={(e) => setTime(e.target.value)}
                      className="h-9 rounded-lg border border-input bg-background px-2 text-sm tabular-nums"
                    >
                      {times.map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p
                      className="flex h-9 items-center text-sm text-muted-foreground"
                      data-testid="booking-closed-day"
                    >
                      {t("closedDay")}
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
          {contactFields}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t(`errors.${error}`)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              disabled={pending || !visitor || (mode === "form" && (!chosenTime || !serviceId))}
              className="bg-brand text-brand-foreground hover:bg-brand/90"
            >
              {mode === "slot" ? t("takeSlot") : t("submit")}
            </Button>
            {slot && mode === "slot" && (
              <button
                type="button"
                className="text-sm text-muted-foreground underline underline-offset-4"
                onClick={() => setMode("form")}
              >
                {t("otherTime")}
              </button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t("privacy")}</p>
        </form>
      )}
    </div>
  );
}

/** A confirmed customer's own link: their friend gets one reward, they get the other. */
function ReferralShare({
  chatKey,
  referral,
}: {
  chatKey: string;
  referral: NonNullable<VisitorBooking["referral"]>;
}) {
  const t = useTranslations("Booking");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/${locale}/c/${chatKey}?ref=${referral.code}`;
  const message = t("shareMessage", { reward: referral.friendReward, link });
  return (
    <div className="grid gap-3 rounded-2xl bg-brand p-5 text-brand-foreground" data-testid="referral-share">
      <p className="text-lg font-semibold">🎁 {t("shareTitle")}</p>
      <p className="text-sm opacity-90">
        {t("shareText", { friend: referral.friendReward, you: referral.referrerReward })}
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full bg-brand-foreground px-4 py-1.5 text-sm font-medium text-brand"
        >
          {t("shareWhatsApp")}
        </a>
        <button
          type="button"
          onClick={() =>
            navigator.clipboard.writeText(link).then(
              () => setCopied(true),
              () => {},
            )
          }
          className="rounded-full px-4 py-1.5 text-sm ring-1 ring-brand-foreground/50"
        >
          {copied ? `✓ ${t("copied")}` : t("copy")}
        </button>
      </div>
    </div>
  );
}
