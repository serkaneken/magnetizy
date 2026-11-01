"use client";

import type { StoredDecision, TestChatMessage } from "@ai-asistan/engines/messaging";
import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import { newTestChatAction, sendTestMessageAction } from "./actions";

const REASONS = new Set([
  "model_requested",
  "low_confidence",
  "unverified_price",
  "no_business_data",
  "not_configured",
  "unavailable",
  "refused",
  "invalid_output",
  "unsupported_message",
  "booking_unclear",
]);

/** The request the business would see on its appointments screen (test chats store nothing). */
export function BookingNote({ booking }: { booking: NonNullable<StoredDecision["booking"]> }) {
  const t = useTranslations("TestChat");
  const when = new Intl.DateTimeFormat(useLocale(), {
    day: "numeric",
    month: "long",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(booking.startsAt));
  return (
    <p className="w-fit rounded-lg bg-brand/10 px-2 py-1 text-xs text-brand" data-testid="booking-note">
      📅 {t("booking", { summary: booking.summary, when })}
    </p>
  );
}

function DecisionNote({ message }: { message: TestChatMessage }) {
  const t = useTranslations("TestChat");
  const d = message.decision;
  if (!d) return null;
  if (d.action === "reply") {
    const titles = [...new Set(d.sources.map((s) => s.sourceTitle))].join(", ");
    return (
      <>
        <p className="text-xs text-emerald-700 dark:text-emerald-400">
          ✓ {t("replied")}
          {titles && <> · {t("sources", { titles })}</>}
        </p>
        {d.booking && <BookingNote booking={d.booking} />}
      </>
    );
  }
  return (
    <p className="text-xs text-amber-700 dark:text-amber-400">
      ↪ {t("handedOff")}
      {d.reason && REASONS.has(d.reason) && <>: {t(`reasons.${d.reason}` as "reasons.unavailable")}</>}
    </p>
  );
}

export function TestChat({
  initial,
  showContinue = false,
}: {
  initial: TestChatMessage[];
  showContinue?: boolean;
}) {
  const t = useTranslations("TestChat");
  const locale = useLocale();
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<"error" | "piiMasked" | null>(null);
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  const suggestions = t.raw("suggestions") as string[];

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, pending]);

  function send(message: string) {
    if (!message.trim()) return;
    setText("");
    setNotice(null);
    startTransition(async () => {
      const result = await sendTestMessageAction(locale, message);
      if ("error" in result) {
        setNotice("error");
        return;
      }
      setMessages(result.messages);
      if (result.pii.length) setNotice("piiMasked");
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    send(text);
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            disabled={pending}
            onClick={() => send(s)}
            className="rounded-full px-3 py-1 text-sm ring-1 ring-foreground/15 hover:bg-muted disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      <section
        aria-label={t("title")}
        aria-live="polite"
        className="grid max-h-[28rem] min-h-48 content-start gap-3 overflow-y-auto rounded-xl bg-muted/40 p-4"
      >
        {messages.length === 0 && !pending && <p className="text-sm text-muted-foreground">{t("empty")}</p>}
        {messages.map((m) => (
          <div
            key={m.id}
            data-testid={`chat-${m.role}`}
            className={cn(
              "grid max-w-[85%] gap-1",
              m.role === "customer" ? "justify-self-end" : "justify-self-start",
            )}
          >
            <span className="sr-only">{m.role === "customer" ? t("you") : t("assistant")}</span>
            <p
              className={cn(
                "rounded-2xl px-3 py-2 text-sm whitespace-pre-line",
                m.role === "customer"
                  ? "bg-primary text-primary-foreground"
                  : "bg-background ring-1 ring-foreground/10",
              )}
            >
              {m.content}
            </p>
            {m.role === "assistant" && <DecisionNote message={m} />}
          </div>
        ))}
        {pending && <p className="animate-pulse text-sm text-muted-foreground">…</p>}
        <div ref={endRef} />
      </section>

      {notice && (
        <p
          role="status"
          className={cn("text-sm", notice === "error" ? "text-destructive" : "text-muted-foreground")}
        >
          {t(notice)}
        </p>
      )}

      <form onSubmit={onSubmit} className="flex gap-2">
        <Input
          aria-label={t("placeholder")}
          placeholder={t("placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          disabled={pending}
        />
        <Button type="submit" disabled={pending || !text.trim()}>
          {t("send")}
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-3">
        {showContinue && messages.length > 0 && (
          <Link href="/dashboard" className={buttonVariants({ size: "lg" })}>
            {t("continue")}
          </Link>
        )}
        {messages.length > 0 && (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await newTestChatAction(locale);
                if (!("error" in result)) setMessages([]);
              })
            }
          >
            {t("newChat")}
          </Button>
        )}
      </div>
    </div>
  );
}
