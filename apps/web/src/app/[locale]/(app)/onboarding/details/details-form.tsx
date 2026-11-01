"use client";

import {
  TONES,
  WEEKDAYS,
  type BusinessDetailsInput,
  type Weekday,
} from "@ai-asistan/engines/onboarding/schemas";
import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveDetailsAction, type FormMode, type WizardActionState } from "../actions";

type Service = BusinessDetailsInput["services"][number];

export function DetailsForm({ initial, mode }: { initial: BusinessDetailsInput; mode: FormMode }) {
  const t = useTranslations("Wizard");
  const ts = useTranslations("Settings");
  const locale = useLocale();
  const [values, setValues] = useState(initial);
  // Stable React keys for service rows, which can be added and removed
  const nextKey = useRef(initial.services.length);
  const [keys, setKeys] = useState(() => initial.services.map((_, i) => i));
  const [state, setState] = useState<WizardActionState>(null);
  const [pending, startTransition] = useTransition();

  const invalid = new Set(state && "sections" in state ? (state.sections ?? []) : []);

  function set<K extends keyof BusinessDetailsInput>(key: K, value: BusinessDetailsInput[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function setDay(day: Weekday, patch: Partial<BusinessDetailsInput["workingHours"][Weekday]>) {
    setValues((v) => ({
      ...v,
      workingHours: { ...v.workingHours, [day]: { ...v.workingHours[day], ...patch } },
    }));
  }

  function setService(index: number, patch: Partial<Service>) {
    setValues((v) => ({ ...v, services: v.services.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  }

  function addService() {
    setValues((v) => ({
      ...v,
      services: [...v.services, { name: "", price: "", durationMinutes: null, upsellWith: "" }],
    }));
    setKeys((k) => [...k, nextKey.current++]);
  }

  function removeService(index: number) {
    setValues((v) => ({ ...v, services: v.services.filter((_, i) => i !== index) }));
    setKeys((k) => k.filter((_, i) => i !== index));
  }

  // Any other named service can be suggested as an add-on
  function addOnChoices(name: string): string[] {
    return [...new Set(values.services.map((s) => s.name.trim()))].filter((n) => n && n !== name.trim());
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      // On success the action redirects and never resolves here
      setState(await saveDetailsAction(locale, values, mode));
    });
  }

  const errors: string[] = [];
  if (state && "error" in state) {
    if (invalid.has("address")) errors.push(t("errors.address"));
    if (invalid.has("city")) errors.push(t("errors.city"));
    if (invalid.has("phone")) errors.push(t("errors.phone"));
    for (const day of WEEKDAYS) {
      if (invalid.has(`workingHours.${day}`)) errors.push(t("errors.hours", { day: t(`days.${day}`) }));
    }
    if (invalid.has("services")) errors.push(t("errors.services"));
    if (invalid.has("bookingUrl")) errors.push(t("errors.bookingUrl"));
    values.services.forEach((_, i) => {
      if (invalid.has(`services.${i}`)) errors.push(t("errors.service", { row: i + 1 }));
    });
    if (!errors.length) errors.push(t("errors.invalid"));
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-8">
      <section className="grid gap-3">
        <h2 className="font-medium">{t("contactSection")}</h2>
        <FormField
          id="address"
          label={t("address")}
          placeholder={t("addressPlaceholder")}
          value={values.address}
          onChange={(e) => set("address", e.target.value)}
          aria-invalid={invalid.has("address")}
          autoComplete="street-address"
          required
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            id="city"
            label={t("city")}
            value={values.city}
            onChange={(e) => set("city", e.target.value)}
            aria-invalid={invalid.has("city")}
            autoComplete="address-level2"
            required
          />
          <FormField
            id="phone"
            type="tel"
            label={t("phone")}
            value={values.phone}
            onChange={(e) => set("phone", e.target.value)}
            aria-invalid={invalid.has("phone")}
            autoComplete="tel"
            required
          />
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="font-medium">{t("hoursSection")}</h2>
        <div className="grid gap-2">
          {WEEKDAYS.map((day) => {
            const d = values.workingHours[day];
            const label = t(`days.${day}`);
            return (
              <div
                key={day}
                className="grid grid-cols-[6.5rem_1fr] items-center gap-2 sm:grid-cols-[8rem_auto_1fr]"
              >
                <span className="text-sm">{label}</span>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={d.closed}
                    onChange={(e) => setDay(day, { closed: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                  {t("closed")}
                </label>
                {!d.closed && (
                  <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                    <Input
                      type="time"
                      aria-label={`${label} ${t("opens")}`}
                      value={d.open}
                      onChange={(e) => setDay(day, { open: e.target.value })}
                      aria-invalid={invalid.has(`workingHours.${day}`)}
                      className="w-28"
                      required
                    />
                    <span className="text-muted-foreground">–</span>
                    <Input
                      type="time"
                      aria-label={`${label} ${t("closes")}`}
                      value={d.close}
                      onChange={(e) => setDay(day, { close: e.target.value })}
                      aria-invalid={invalid.has(`workingHours.${day}`)}
                      className="w-28"
                      required
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="grid gap-3">
        <div>
          <h2 className="font-medium">{t("servicesSection")}</h2>
          <p className="text-sm text-muted-foreground">{t("servicesHint")}</p>
        </div>
        <div className="grid gap-3">
          {values.services.map((s, i) => (
            <div
              key={keys[i]}
              className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_7rem_6rem_auto]"
              data-testid="service-row"
            >
              <div className="col-span-2 grid gap-1.5 sm:col-span-1">
                <Label htmlFor={`service-name-${keys[i]}`}>{t("serviceName")}</Label>
                <Input
                  id={`service-name-${keys[i]}`}
                  value={s.name}
                  onChange={(e) => setService(i, { name: e.target.value })}
                  aria-invalid={invalid.has(`services.${i}`)}
                  maxLength={120}
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`service-price-${keys[i]}`}>{t("servicePrice")}</Label>
                <Input
                  id={`service-price-${keys[i]}`}
                  inputMode="decimal"
                  value={s.price}
                  onChange={(e) => setService(i, { price: e.target.value })}
                  aria-invalid={invalid.has(`services.${i}`)}
                  maxLength={30}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`service-duration-${keys[i]}`}>{t("serviceDuration")}</Label>
                <Input
                  id={`service-duration-${keys[i]}`}
                  type="number"
                  min={5}
                  max={1440}
                  step={5}
                  value={s.durationMinutes ?? ""}
                  onChange={(e) =>
                    setService(i, { durationMinutes: e.target.value === "" ? null : Number(e.target.value) })
                  }
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                onClick={() => removeService(i)}
                disabled={values.services.length === 1}
                className="col-span-2 justify-self-start sm:col-span-1"
              >
                {t("removeService")}
              </Button>
              {addOnChoices(s.name).length > 0 && (
                <label className="col-span-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground sm:col-span-4">
                  {t("upsellLabel")}
                  <select
                    value={s.upsellWith ?? ""}
                    onChange={(e) => setService(i, { upsellWith: e.target.value })}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-foreground"
                    data-testid="service-upsell"
                  >
                    <option value="">{t("upsellNone")}</option>
                    {addOnChoices(s.name).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          ))}
        </div>
        <Button type="button" variant="outline" onClick={addService} className="justify-self-start">
          + {t("addService")}
        </Button>
      </section>

      <fieldset className="grid gap-3">
        <legend className="mb-3 font-medium">{t("toneSection")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {TONES.map((tone) => (
            <label
              key={tone}
              className={cn(
                "grid cursor-pointer gap-1 rounded-xl p-3 ring-1 ring-foreground/10 hover:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                values.tone === tone && "bg-muted ring-2 ring-primary",
              )}
            >
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="radio"
                  name="tone"
                  value={tone}
                  checked={values.tone === tone}
                  onChange={() => set("tone", tone)}
                  className="size-4 accent-primary"
                />
                {t(`tones.${tone}`)}
              </span>
              <span className="text-sm text-muted-foreground">{t(`toneExamples.${tone}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <section className="grid gap-2">
        <h2 className="font-medium">{t("goalSection")}</h2>
        <FormField
          id="monthly-goal"
          type="number"
          min={1}
          max={100000}
          inputMode="numeric"
          label={t("goalLabel")}
          hint={t("goalHint")}
          value={values.monthlyGoal ?? ""}
          onChange={(e) => set("monthlyGoal", e.target.value === "" ? null : Number(e.target.value))}
          className="w-32"
        />
      </section>

      <section className="grid gap-2">
        <h2 className="font-medium">{t("salesSection")}</h2>
        <FormField
          id="booking-url"
          type="text"
          inputMode="url"
          label={t("bookingUrlLabel")}
          hint={t("bookingUrlHint")}
          placeholder="https://"
          value={values.bookingUrl ?? ""}
          onChange={(e) => set("bookingUrl", e.target.value)}
          aria-invalid={invalid.has("bookingUrl")}
          maxLength={500}
        />
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={values.followUpEnabled ?? true}
            onChange={(e) => set("followUpEnabled", e.target.checked)}
            className="mt-0.5 size-4 accent-primary"
            data-testid="follow-up-enabled"
          />
          <span className="grid gap-0.5">
            <span>{t("followUpLabel")}</span>
            <span className="text-muted-foreground">{t("followUpHint")}</span>
          </span>
        </label>
      </section>

      {errors.length > 0 && (
        <div role="alert" className="grid gap-1 text-sm text-destructive">
          {errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}
      {state && "saved" in state && (
        <p role="status" className="text-sm text-brand">
          ✓ {ts("saved")}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending} className="justify-self-start">
        {mode === "settings" ? ts("save") : t("save")}
      </Button>
    </form>
  );
}
