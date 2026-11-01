"use client";

import type { KnowledgeGap } from "@ai-asistan/engines/knowledge";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { answerGapAction, dismissGapAction } from "./actions";

function GapRow({ gap }: { gap: KnowledgeGap }) {
  const t = useTranslations("Knowledge.gaps");
  const locale = useLocale();
  const [answer, setAnswer] = useState("");
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFailed(false);
    startTransition(async () => {
      const r = await answerGapAction(locale, { id: gap.id, answer });
      if (r && "error" in r) setFailed(true);
    });
  }

  return (
    <li
      className="grid gap-2 rounded-xl bg-background p-3 ring-1 ring-foreground/10"
      data-testid="knowledge-gap"
    >
      <p className="font-medium">
        “{gap.question}”
        {gap.times > 1 && (
          <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-400">
            {t("times", { count: gap.times })}
          </span>
        )}
      </p>
      <form onSubmit={onSubmit} className="grid gap-2">
        <Textarea
          aria-label={t("answerLabel", { question: gap.question })}
          placeholder={t("placeholder")}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          rows={2}
          maxLength={2000}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={pending || answer.trim().length < 2}>
            {t("teach")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => startTransition(async () => void (await dismissGapAction(locale, gap.id)))}
          >
            {t("dismiss")}
          </Button>
          {failed && (
            <span role="alert" className="text-sm text-destructive">
              {t("error")}
            </span>
          )}
        </div>
      </form>
    </li>
  );
}

/** "This week the assistant could not answer these": one answer and it knows next time. */
export function KnowledgeGaps({ gaps }: { gaps: KnowledgeGap[] }) {
  const t = useTranslations("Knowledge.gaps");
  if (!gaps.length) return null;
  return (
    <section
      id="gaps"
      className="grid scroll-mt-20 gap-3 rounded-2xl bg-amber-500/5 p-4 ring-1 ring-amber-500/30"
    >
      <div>
        <h2 className="font-medium">{t("title", { count: gaps.length })}</h2>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      <ul className="grid gap-2">
        {gaps.map((gap) => (
          <GapRow key={gap.id} gap={gap} />
        ))}
      </ul>
    </section>
  );
}
