"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { connectWhatsAppAction, type WhatsAppConnectError } from "./actions";

export function WhatsAppConnect({ connectedNumber }: { connectedNumber: string | null }) {
  const t = useTranslations("Settings.whatsapp");
  const locale = useLocale();
  const [editing, setEditing] = useState(connectedNumber === null);
  const [error, setError] = useState<WhatsAppConnectError | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const r = await connectWhatsAppAction(locale, {
        phoneNumberId: form.get("phoneNumberId"),
        accessToken: form.get("accessToken"),
      });
      if ("error" in r) setError(r.error);
      else setEditing(false);
    });
  }

  return (
    <section className="grid gap-4 rounded-xl p-4 ring-1 ring-foreground/10">
      <div>
        <h2 className="font-medium">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      {connectedNumber && !editing ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand/10 p-3 text-sm">
          <span className="font-medium" data-testid="whatsapp-connected">
            ✓ {t("connected", { number: connectedNumber })}
          </span>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            {t("change")}
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="wa-phone-number-id">{t("phoneNumberId")}</Label>
            <Input
              id="wa-phone-number-id"
              name="phoneNumberId"
              inputMode="numeric"
              pattern="\d{6,20}"
              autoComplete="off"
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="wa-access-token">{t("accessToken")}</Label>
            <Input
              id="wa-access-token"
              name="accessToken"
              type="password"
              autoComplete="off"
              minLength={20}
              required
            />
            <p className="text-xs text-muted-foreground">{t("tokenHint")}</p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t(`errors.${error}`)}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? t("checking") : t("connect")}
            </Button>
            {connectedNumber && (
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                {t("cancel")}
              </Button>
            )}
          </div>
        </form>
      )}
      <p className="text-xs text-muted-foreground">{t("windowNote")}</p>
    </section>
  );
}
