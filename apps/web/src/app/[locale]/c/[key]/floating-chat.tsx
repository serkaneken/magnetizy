"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { PublicChat } from "./public-chat";

/** The assistant as a bubble on every part of the page; links to #chat open it. */
export function FloatingChat({ chatKey, businessName }: { chatKey: string; businessName: string }) {
  const t = useTranslations("PublicChat");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const sync = () => {
      if (window.location.hash === "#chat") setOpen(true);
    };
    // Deep link (#chat) on first load; deferred so it isn't a synchronous state update in the effect
    queueMicrotask(sync);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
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
          <PublicChat chatKey={chatKey} businessName={businessName} compact />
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
