"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { createResetLinkAction } from "./actions";

export function ResetLinkButton({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations("Admin.reset");
  const locale = useLocale();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!url) {
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => startTransition(async () => setUrl((await createResetLinkAction(locale, userId)).url))}
      >
        {t("create")}
      </Button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2" data-testid="reset-link">
      <a
        href={`https://wa.me/?text=${encodeURIComponent(t("whatsappText", { name, url }))}`}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({ size: "sm" })}
      >
        {t("send")}
      </a>
      <Button
        size="sm"
        variant="outline"
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? t("copied") : t("copy")}
      </Button>
      <code className="sr-only">{url}</code>
    </span>
  );
}
