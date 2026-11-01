"use client";

import type { InboxState, TestChatMessage } from "@ai-asistan/engines/messaging";
import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { BookingNote } from "../../onboarding/test/test-chat";
import { closeAction, handBackAction, replyAction, takeOverAction, type InboxActionResult } from "../actions";

const BUBBLE: Record<TestChatMessage["role"], string> = {
  customer: "justify-self-start bg-muted",
  assistant: "justify-self-end bg-background ring-1 ring-foreground/10",
  staff: "justify-self-end bg-brand text-brand-foreground",
  system: "",
};

type ErrorMessage = "error" | "windowClosed" | "notConnected" | "sendFailed";

// WhatsApp failures tell the owner what to do; everything else is a generic retry
const ERRORS: Partial<Record<Extract<InboxActionResult, { error: string }>["error"], ErrorMessage>> = {
  window_closed: "windowClosed",
  not_connected: "notConnected",
  send_failed: "sendFailed",
};

export function ConversationView({
  id,
  state,
  messages,
}: {
  id: string;
  state: InboxState;
  messages: TestChatMessage[];
}) {
  const t = useTranslations("Inbox");
  const locale = useLocale();
  const [text, setText] = useState("");
  const [error, setError] = useState<ErrorMessage | null>(null);
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  function act(fn: () => Promise<InboxActionResult>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if ("error" in result) setError(ERRORS[result.error] ?? "error");
      else after?.();
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!text.trim()) return;
    act(
      () => replyAction(locale, id, text),
      () => setText(""),
    );
  }

  return (
    <div className="grid gap-4">
      <p
        role="status"
        data-testid="conversation-state"
        className={cn(
          "rounded-lg px-3 py-2 text-sm",
          state === "waiting"
            ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
            : "bg-muted text-muted-foreground",
        )}
      >
        {t(`${state}Note`)}
      </p>

      <section
        aria-live="polite"
        className="grid max-h-[32rem] content-start gap-3 overflow-y-auto rounded-xl bg-muted/30 p-4"
      >
        {messages.map((m) =>
          m.role === "system" ? (
            <p
              key={m.id}
              className="py-1 text-center text-xs text-muted-foreground"
              data-testid="message-closed"
            >
              — {t("closedMarker")} —
            </p>
          ) : (
            <div
              key={m.id}
              className={cn(
                "grid max-w-[85%] gap-1",
                m.role === "customer" ? "justify-self-start" : "justify-self-end",
              )}
            >
              <span className="text-xs text-muted-foreground">
                {t(m.role === "staff" ? "staff" : m.role === "customer" ? "customer" : "assistant")}
              </span>
              <p
                data-testid={`message-${m.role}`}
                className={cn("rounded-2xl px-3 py-2 text-sm whitespace-pre-line", BUBBLE[m.role])}
              >
                {m.content}
              </p>
              {m.decision?.booking && <BookingNote booking={m.decision.booking} />}
              {m.decision?.action === "handoff" && (
                <span className="text-xs text-amber-700 dark:text-amber-400">↪ {t("handedOff")}</span>
              )}
            </div>
          ),
        )}
        <div ref={endRef} />
      </section>

      {state !== "closed" && (
        <form onSubmit={onSubmit} className="grid gap-2">
          <Textarea
            aria-label={t("replyPlaceholder")}
            placeholder={t("replyPlaceholder")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, Shift+Enter adds a line, like any chat
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={3}
            maxLength={2000}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending || !text.trim()}>
              {t("send")}
            </Button>
            {state === "assistant" && (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => act(() => takeOverAction(locale, id))}
              >
                {t("takeOver")}
              </Button>
            )}
            {(state === "mine" || state === "waiting") && (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => act(() => handBackAction(locale, id))}
              >
                {t("handBack")}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => act(() => closeAction(locale, id))}
            >
              {t("close")}
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(error)}
        </p>
      )}
    </div>
  );
}
