"use client";

import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loadVisitorChatAction, sendVisitorMessageAction, type PublicMessage } from "./actions";
import { visitorId } from "./visitor";

/** Where the chat's "booking form" shortcut goes: the form on this page, or the page in a new tab. */
export type BookTarget = { onClick: () => void } | { href: string };

export function PublicChat({
  chatKey,
  businessName,
  compact,
  book,
}: {
  chatKey: string;
  businessName: string;
  compact?: boolean;
  book?: BookTarget;
}) {
  const t = useTranslations("PublicChat");
  const locale = useLocale();
  const [visitor, setVisitor] = useState<string | null>(null);
  const [messages, setMessages] = useState<PublicMessage[]>([]);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<"rateLimited" | "error" | null>(null);
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  const suggestions = t.raw("suggestions") as string[];

  useEffect(() => {
    const id = visitorId();
    // The visitor can type once their earlier messages (if any) are loaded
    loadVisitorChatAction(chatKey, id).then((r) => {
      setVisitor(id);
      if ("messages" in r) setMessages(r.messages);
    });
  }, [chatKey]);

  // A person at the business may answer from the inbox: pick up new messages while the chat is
  // open. Only once a conversation exists, only in a visible tab, and never during a send.
  const hasConversation = messages.length > 0;
  useEffect(() => {
    if (!visitor || !hasConversation || pending) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadVisitorChatAction(chatKey, visitor).then((r) => {
        if ("messages" in r) setMessages(r.messages);
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [chatKey, visitor, hasConversation, pending]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, pending]);

  function send(message: string) {
    if (!visitor || !message.trim()) return;
    setText("");
    setNotice(null);
    // Show the visitor's message right away; the server's list replaces it
    setMessages((m) => [...m, { id: `pending-${m.length}`, role: "customer", content: message }]);
    startTransition(async () => {
      const result = await sendVisitorMessageAction(chatKey, visitor, locale, message);
      if ("messages" in result) setMessages(result.messages);
      else setNotice(result.error === "rate_limited" ? "rateLimited" : "error");
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    send(text);
  }

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col bg-background",
        compact ? "h-full" : "h-[32rem] rounded-2xl ring-1 ring-foreground/10",
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b bg-brand px-4 py-3 text-brand-foreground">
        <div className="min-w-0">
          <p className="truncate font-medium">{compact ? businessName : t("chatTitle")}</p>
          <p className="text-xs opacity-80">{t("chatSubtitle")}</p>
        </div>
        {/* A form needs no answer from anyone: it works even when the assistant cannot reply */}
        {book &&
          ("href" in book ? (
            <a
              href={book.href}
              target="_blank"
              rel="noopener"
              className="shrink-0 rounded-full bg-brand-foreground/15 px-3 py-1 text-xs font-medium"
            >
              📅 {t("bookForm")}
            </a>
          ) : (
            <button
              type="button"
              onClick={book.onClick}
              className="shrink-0 rounded-full bg-brand-foreground/15 px-3 py-1 text-xs font-medium"
            >
              📅 {t("bookForm")}
            </button>
          ))}
      </div>

      <div aria-live="polite" className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto p-3">
        <p className="max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-sm">
          {t("greeting", { name: businessName })}
        </p>
        {messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                disabled={pending || !visitor}
                onClick={() => send(s)}
                className="rounded-full px-3 py-1 text-xs ring-1 ring-brand/40 hover:bg-brand/10 disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {messages.map((m) =>
          m.role === "closed" ? (
            <div
              key={m.id}
              className="grid gap-0.5 py-2 text-center text-xs text-muted-foreground"
              data-testid="public-closed"
            >
              <span>— {t("closed")} —</span>
              <span>{t("closedHint")}</span>
            </div>
          ) : (
            <p
              key={m.id}
              data-testid={`public-${m.role}`}
              className={cn(
                "max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-line",
                m.role === "customer" ? "justify-self-end bg-brand text-brand-foreground" : "bg-muted",
              )}
            >
              {m.content}
            </p>
          ),
        )}
        {pending && <p className="animate-pulse text-sm text-muted-foreground">…</p>}
        <div ref={endRef} />
      </div>

      {notice && (
        <p role="status" className="px-3 text-xs text-destructive">
          {t(notice)}
        </p>
      )}
      <form onSubmit={onSubmit} className="flex gap-2 border-t p-3">
        <Input
          aria-label={t("placeholder")}
          placeholder={t("placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          disabled={!visitor}
        />
        <Button
          type="submit"
          disabled={pending || !text.trim() || !visitor}
          className="bg-brand text-brand-foreground hover:bg-brand/90"
        >
          {t("send")}
        </Button>
      </form>
      <p className="px-3 pb-2 text-center text-[10px] text-muted-foreground">
        {t("privacy")} · {t("poweredBy")}
      </p>
    </div>
  );
}
