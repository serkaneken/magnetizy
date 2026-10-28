"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useRef } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { addProspectAction } from "./actions";
import { SectorSelect, type SectorOption } from "./place-search";

export function AddProspect({
  sectors,
  initialTemplateId,
}: {
  sectors: SectorOption[];
  initialTemplateId: string;
}) {
  const t = useTranslations("Admin.prospects");
  const locale = useLocale();
  const [state, action, pending] = useActionState(addProspectAction.bind(null, locale), null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state && "ok" in state) ref.current?.reset();
  }, [state]);

  return (
    <section className="grid gap-3">
      <h2 className="font-medium">{t("addTitle")}</h2>
      <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2">
        <FormField id="businessName" name="businessName" label={t("businessName")} maxLength={200} required />
        <div className="grid gap-1.5">
          <Label htmlFor="sectorTemplateId">{t("sector")}</Label>
          <SectorSelect
            sectors={sectors}
            id="sectorTemplateId"
            name="sectorTemplateId"
            defaultValue={initialTemplateId}
          />
        </div>
        <FormField id="district" name="district" label={t("district")} maxLength={80} />
        <FormField id="city" name="city" label={t("city")} maxLength={80} />
        <FormField id="publicPhone" name="publicPhone" type="tel" label={t("phone")} maxLength={40} />
        <FormField id="website" name="website" label={t("website")} maxLength={300} />
        {state && "error" in state && (
          <p role="alert" className="text-sm text-destructive sm:col-span-2">
            {t("invalid")}
          </p>
        )}
        <Button type="submit" disabled={pending} className="justify-self-start">
          {t("add")}
        </Button>
      </form>
    </section>
  );
}
