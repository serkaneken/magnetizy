"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { deleteSourceAction, retrySourceAction } from "./actions";

export interface SourceView {
  id: string;
  type: "url" | "text" | "pdf";
  title: string;
  url: string | null;
  status: "pending" | "processing" | "ready" | "failed";
  error: string | null;
  chunkCount: number;
  preview: string | null;
}

const SOURCE_ERRORS = new Set([
  "invalid_url",
  "blocked_address",
  "fetch_failed",
  "http_error",
  "unsupported_type",
  "too_large",
  "too_many_redirects",
  "empty_content",
  "embedding_failed",
]);

const STATUS_STYLE: Record<SourceView["status"], string> = {
  pending: "bg-muted text-muted-foreground",
  processing: "bg-muted text-muted-foreground animate-pulse",
  ready: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  failed: "bg-destructive/10 text-destructive",
};

export function SourceList({ sources }: { sources: SourceView[] }) {
  const t = useTranslations("Knowledge");
  const locale = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const working = sources.some((s) => s.status === "pending" || s.status === "processing");

  // The worker indexes in the background; poll until every source has settled
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(timer);
  }, [working, router]);

  return (
    <section className="grid gap-3">
      <h2 className="font-medium">{t("sourcesTitle")}</h2>
      {sources.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="grid gap-2">
          {sources.map((s) => (
            <li
              key={s.id}
              className="grid gap-2 rounded-xl p-3 ring-1 ring-foreground/10"
              data-testid="source"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {t(`type.${s.type}`)}
                    {s.url && <> · {s.url}</>}
                    {s.status === "ready" && <> · {t("chunks", { count: s.chunkCount })}</>}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[s.status])}
                  >
                    {t(`status.${s.status}`)}
                  </span>
                  {(s.status === "failed" || s.status === "pending") && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() => startTransition(() => void retrySourceAction(locale, s.id))}
                    >
                      {t("retry")}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => startTransition(() => deleteSourceAction(locale, s.id))}
                  >
                    {t("delete")}
                  </Button>
                </div>
              </div>
              {s.status === "failed" && s.error && SOURCE_ERRORS.has(s.error) && (
                <p className="text-sm text-destructive">
                  {t(`sourceErrors.${s.error}` as "sourceErrors.fetch_failed")}
                </p>
              )}
              {s.status === "ready" && s.preview && (
                <p className="line-clamp-2 text-sm text-muted-foreground">{s.preview}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
