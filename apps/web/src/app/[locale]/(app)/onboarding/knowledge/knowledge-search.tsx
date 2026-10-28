"use client";

import type { KnowledgeMatch } from "@ai-asistan/engines/knowledge";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { searchKnowledgeAction } from "./actions";

export function KnowledgeSearch() {
  const t = useTranslations("Knowledge");
  const locale = useLocale();
  const [matches, setMatches] = useState<KnowledgeMatch[] | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const query = String(new FormData(e.currentTarget).get("q") ?? "");
    startTransition(async () => setMatches(await searchKnowledgeAction(locale, query)));
  }

  return (
    <section className="grid gap-3 rounded-xl bg-muted/50 p-4">
      <div>
        <h2 className="font-medium">{t("searchTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("searchHint")}</p>
      </div>
      <form onSubmit={onSubmit} className="flex gap-2">
        <Input
          name="q"
          aria-label={t("searchTitle")}
          placeholder={t("searchPlaceholder")}
          minLength={2}
          maxLength={300}
          required
          className="bg-background"
        />
        <Button type="submit" disabled={pending}>
          {t("search")}
        </Button>
      </form>
      {matches?.length === 0 && <p className="text-sm text-muted-foreground">{t("noMatches")}</p>}
      {matches && matches.length > 0 && (
        <ol className="grid gap-2" aria-label={t("searchTitle")}>
          {matches.map((m) => (
            <li
              key={m.chunkId}
              className="grid gap-1 rounded-lg bg-background p-3 text-sm ring-1 ring-foreground/10"
            >
              <span className="truncate text-xs text-muted-foreground">{m.sourceTitle}</span>
              <p className="line-clamp-4 whitespace-pre-line">{m.content}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
