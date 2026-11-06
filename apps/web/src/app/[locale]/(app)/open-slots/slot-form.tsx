"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createOpenSlotAction, type SlotActionResult } from "./actions";

export interface SlotService {
  id: string;
  name: string;
  price: string | null;
  /** null: offered at every location */
  locationId: string | null;
}

type ErrorCode = Extract<SlotActionResult, { error: string }>["error"];

/** "Tomorrow 14:00 is free": the service and time the owner wants filled. */
export function SlotForm({
  services,
  locations,
  today,
  tomorrow,
}: {
  services: SlotService[];
  /** Shown only when the business has more than one */
  locations: { id: string; name: string }[];
  today: string;
  tomorrow: string;
}) {
  const t = useTranslations("OpenSlots");
  const locale = useLocale();
  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  const offered = services.filter((s) => s.locationId === null || s.locationId === locationId);
  const [serviceId, setServiceId] = useState(offered[0]?.id ?? "");
  const chosen = offered.some((s) => s.id === serviceId) ? serviceId : (offered[0]?.id ?? "");
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState("14:00");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createOpenSlotAction({ locale, locationId, catalogItemId: chosen, date, time });
      if ("error" in result) setError(result.error);
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4" data-testid="slot-form">
      {locations.length > 1 && (
        <div className="grid gap-1.5">
          <Label htmlFor="slot-location">{t("location")}</Label>
          <select
            id="slot-location"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <div className="grid gap-1.5">
          <Label htmlFor="slot-service">{t("service")}</Label>
          <select
            id="slot-service"
            value={chosen}
            onChange={(e) => setServiceId(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
          >
            {offered.map((s) => (
              <option key={s.id} value={s.id}>
                {s.price ? `${s.name} · ${s.price}` : s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="slot-date">{t("date")}</Label>
          <Input
            id="slot-date"
            type="date"
            required
            min={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="slot-time">{t("time")}</Label>
          <Input
            id="slot-time"
            type="time"
            required
            step={900}
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}
      <Button type="submit" disabled={pending || !chosen} className="justify-self-start">
        🎯 {t("create")}
      </Button>
    </form>
  );
}
