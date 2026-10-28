"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useActionState, useEffect, useRef, useState } from "react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  addPdfSourceAction,
  addTextSourceAction,
  addUrlSourceAction,
  type KnowledgeActionState,
} from "./actions";

const TABS = ["url", "text", "pdf"] as const;
type Tab = (typeof TABS)[number];

function ErrorText({ state }: { state: KnowledgeActionState }) {
  const t = useTranslations("Knowledge");
  if (!state || !("error" in state)) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(`errors.${state.error}`)}
    </p>
  );
}

/** Clears the form after a successful submit so the next source can be added. */
function useResetOnSuccess(state: KnowledgeActionState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state && "ok" in state) ref.current?.reset();
  }, [state]);
  return ref;
}

function UrlForm({ locale }: { locale: string }) {
  const t = useTranslations("Knowledge");
  const [state, action, pending] = useActionState(addUrlSourceAction.bind(null, locale), null);
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="grid gap-3">
      <FormField
        id="url"
        name="url"
        label={t("urlLabel")}
        placeholder={t("urlPlaceholder")}
        hint={t("urlHint")}
        inputMode="url"
        autoComplete="url"
        required
      />
      <ErrorText state={state} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        {t("addUrl")}
      </Button>
    </form>
  );
}

function TextForm({ locale }: { locale: string }) {
  const t = useTranslations("Knowledge");
  const [state, action, pending] = useActionState(addTextSourceAction.bind(null, locale), null);
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="grid gap-3">
      <FormField
        id="title"
        name="title"
        label={t("textTitle")}
        placeholder={t("textTitlePlaceholder")}
        maxLength={200}
        required
      />
      <div className="grid gap-1.5">
        <Label htmlFor="content">{t("textContent")}</Label>
        <Textarea
          id="content"
          name="content"
          placeholder={t("textContentPlaceholder")}
          rows={6}
          minLength={20}
          required
        />
      </div>
      <ErrorText state={state} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        {t("addText")}
      </Button>
    </form>
  );
}

function PdfForm({ locale }: { locale: string }) {
  const t = useTranslations("Knowledge");
  const [state, action, pending] = useActionState(addPdfSourceAction.bind(null, locale), null);
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="file">{t("pdfLabel")}</Label>
        <Input id="file" name="file" type="file" accept="application/pdf,.pdf" required />
      </div>
      <ErrorText state={state} />
      <Button type="submit" disabled={pending} className="justify-self-start">
        {t("addPdf")}
      </Button>
    </form>
  );
}

export function AddSource() {
  const t = useTranslations("Knowledge");
  const locale = useLocale();
  // A website is the fastest way to a useful knowledge base, so it is the default
  const [tab, setTab] = useState<Tab>("url");

  return (
    <section className="grid gap-4 rounded-xl p-4 ring-1 ring-foreground/10">
      <div role="tablist" className="flex gap-1 rounded-lg bg-muted p-1">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors",
              tab === key && "bg-background font-medium text-foreground shadow-sm",
            )}
          >
            {t(`tabs.${key}`)}
          </button>
        ))}
      </div>
      {tab === "url" && <UrlForm locale={locale} />}
      {tab === "text" && <TextForm locale={locale} />}
      {tab === "pdf" && <PdfForm locale={locale} />}
    </section>
  );
}
