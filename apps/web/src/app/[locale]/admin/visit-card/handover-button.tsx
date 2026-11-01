"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { createHandoverAction, type HandoverActionResult } from "./actions";

/** "Yes, let's start": the owner scans the code (or gets the link) and the demo becomes theirs. */
export function HandoverButton({ prospectId, businessName }: { prospectId: string; businessName: string }) {
  const t = useTranslations("Admin.handover");
  const locale = useLocale();
  const [result, setResult] = useState<HandoverActionResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!result || "error" in result) {
    return (
      <div className="grid gap-2">
        <Button
          disabled={pending}
          onClick={() =>
            startTransition(async () => setResult(await createHandoverAction(locale, prospectId)))
          }
          className="justify-self-start bg-brand text-brand-foreground hover:bg-brand/90"
        >
          {t("create")}
        </Button>
        {result && (
          <p role="alert" className="text-sm text-destructive">
            {t("noDemo")}
          </p>
        )}
      </div>
    );
  }

  const message = t("whatsappText", { business: businessName, url: result.url });
  return (
    <div className="grid gap-3 rounded-lg p-3 ring-1 ring-brand/40" data-testid="handover-ready">
      <p className="text-sm font-medium">{t("ready")}</p>
      <div
        className="w-44 justify-self-center rounded-xl bg-white p-3 [&_svg]:h-auto [&_svg]:w-full"
        // Server-generated SVG from our own QR library, not user input
        dangerouslySetInnerHTML={{ __html: result.qr }}
      />
      <code className="truncate rounded bg-muted px-2 py-1 text-xs" data-testid="handover-url">
        {result.url}
      </code>
      <div className="flex flex-wrap gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ size: "sm" })}
        >
          {t("sendWhatsapp")}
        </a>
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            await navigator.clipboard.writeText(result.url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? t("copied") : t("copy")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("note")}</p>
    </div>
  );
}
