"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { scrollToBooking } from "./booking-form";
import { PublicChat } from "./public-chat";

const OPEN_EVENT = "ai-asistan:open-chat";

/**
 * Opens the floating chat from anywhere on the page. A button, not an #chat link: hash links
 * add history entries the Next router doesn't know, which breaks the back button.
 */
export function OpenChatButton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      {children}
    </button>
  );
}

/** The assistant as a bubble on every part of the page. A shared link ending in #chat opens it on arrival. */
export function FloatingChat({
  chatKey,
  businessName,
  canBook,
}: {
  chatKey: string;
  businessName: string;
  canBook: boolean;
}) {
  const t = useTranslations("PublicChat");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    // Deep link (#chat) on first load; deferred so it isn't a synchronous state update in the effect
    if (window.location.hash === "#chat") queueMicrotask(show);
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);

  function close() {
    setOpen(false);
    // Clear the hash so "Hemen yaz" can open the chat again
    if (window.location.hash === "#chat")
      history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  return (
    <>
      {open && (
        <div className="fixed inset-x-3 bottom-24 z-40 h-[min(36rem,calc(100dvh-8rem))] overflow-hidden rounded-2xl shadow-2xl ring-1 ring-foreground/10 sm:right-5 sm:left-auto sm:w-[23rem]">
          <PublicChat
            chatKey={chatKey}
            businessName={businessName}
            compact
            book={
              canBook
                ? {
                    onClick: () => {
                      close();
                      scrollToBooking();
                    },
                  }
                : undefined
            }
          />
        </div>
      )}
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={open ? t("closeChat") : t("openChat")}
        aria-expanded={open}
        className="fixed right-5 bottom-5 z-40 grid size-14 place-items-center rounded-full bg-brand text-brand-foreground shadow-lg transition-transform hover:scale-105"
      >
        {open ? (
          <span aria-hidden className="text-2xl leading-none">
            ×
          </span>
        ) : (
          <svg
            aria-hidden
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        )}
      </button>
    </>
  );
}
