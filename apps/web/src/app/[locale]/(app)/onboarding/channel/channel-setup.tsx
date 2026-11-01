"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { createWebchatAction } from "./actions";

export function CopyButton({ value }: { value: string }) {
  const t = useTranslations("Channel");
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? t("copied") : t("copy")}
    </Button>
  );
}

export function ChannelSetup({
  appUrl,
  locale,
  chatKey,
  showDone = false,
}: {
  appUrl: string;
  locale: string;
  chatKey: string | null;
  showDone?: boolean;
}) {
  const t = useTranslations("Channel");
  const [key, setKey] = useState(chatKey);
  const [pending, startTransition] = useTransition();

  if (!key) {
    return (
      <Button
        size="lg"
        className="justify-self-start"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await createWebchatAction(locale);
            if (result) setKey(result);
          })
        }
      >
        {t("create")}
      </Button>
    );
  }

  const pageUrl = `${appUrl}/${locale}/c/${key}`;
  const snippet = `<script src="${appUrl}/widget.js" data-key="${key}" data-lang="${locale}" async></script>`;

  return (
    <div className="grid gap-6">
      <section className="grid gap-3 rounded-xl p-4 ring-1 ring-foreground/10">
        <h2 className="font-medium">{t("pageTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("pageText")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code
            data-testid="page-url"
            className="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2 text-xs"
          >
            {pageUrl}
          </code>
          <CopyButton value={pageUrl} />
          <a
            href={pageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ size: "sm" })}
          >
            {t("open")}
          </a>
        </div>
      </section>

      <section className="grid gap-3 rounded-xl p-4 ring-1 ring-foreground/10">
        <h2 className="font-medium">{t("widgetTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("widgetText")}</p>
        <div className="flex flex-wrap items-start gap-2">
          <code className="min-w-0 flex-1 rounded-lg bg-muted px-3 py-2 text-xs break-all">{snippet}</code>
          <CopyButton value={snippet} />
        </div>
      </section>

      <p className="text-sm text-muted-foreground">{t("soon")}</p>
      {showDone && (
        <Link href="/dashboard" className={buttonVariants({ size: "lg", className: "justify-self-start" })}>
          {t("done")}
        </Link>
      )}
    </div>
  );
}
