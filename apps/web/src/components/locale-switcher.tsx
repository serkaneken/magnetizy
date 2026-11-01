"use client";

import { Menu } from "@base-ui/react/menu";
import { cn } from "cn";
import { Check, Languages } from "lucide-react";
import { useLocale } from "next-intl";
import { Suspense, useId } from "react";
import { Link, usePathname } from "@/i18n/navigation";

// Inline SVG: flag emojis show as plain letters on Windows
function TurkishFlag() {
  return (
    <svg viewBox="0 0 1200 800" aria-hidden className="h-full w-full">
      <rect width="1200" height="800" fill="#E30A17" />
      <circle cx="425" cy="400" r="200" fill="#fff" />
      <circle cx="475" cy="400" r="160" fill="#E30A17" />
      <path fill="#fff" d="m583.334 400 180.901 58.779-111.804-153.885v190.212l111.804-153.885z" />
    </svg>
  );
}

function BritishFlag() {
  const id = useId();
  return (
    <svg viewBox="0 0 60 30" aria-hidden className="h-full w-full" preserveAspectRatio="xMidYMid slice">
      <clipPath id={`${id}-s`}>
        <path d="M0,0 v30 h60 v-30 z" />
      </clipPath>
      <clipPath id={`${id}-t`}>
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <g clipPath={`url(#${id}-s)`}>
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" clipPath={`url(#${id}-t)`} stroke="#C8102E" strokeWidth="4" />
        <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  );
}

// Language names are written in their own language, so anyone can find theirs
const LANGUAGES = [
  { locale: "tr", name: "Türkçe", Flag: TurkishFlag },
  { locale: "en", name: "English", Flag: BritishFlag },
] as const;

function LanguageMenu() {
  const pathname = usePathname();
  const current = useLocale();
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="Dil / Language"
        className="flex h-8 items-center gap-1 rounded-full px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground data-[popup-open]:bg-muted data-[popup-open]:text-foreground"
      >
        <Languages className="size-4" aria-hidden />
        <span className="text-xs font-medium uppercase">{current}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50">
          <Menu.Popup className="grid min-w-40 gap-0.5 rounded-xl bg-popover p-1 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10">
            {LANGUAGES.map(({ locale, name, Flag }) => (
              <Menu.LinkItem
                key={locale}
                render={<Link href={pathname} locale={locale} />}
                aria-current={locale === current ? "true" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-muted",
                  locale === current && "font-medium",
                )}
              >
                <span className="block h-3.5 w-5 shrink-0 overflow-hidden rounded-[2px] ring-1 ring-foreground/15">
                  <Flag />
                </span>
                <span className="flex-1">{name}</span>
                {locale === current && <Check className="size-4 text-brand" aria-hidden />}
              </Menu.LinkItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** The current path is only known at request time on dynamic routes, so it streams in. */
export function LocaleSwitcher() {
  return (
    <Suspense fallback={<span className="w-14" />}>
      <LanguageMenu />
    </Suspense>
  );
}
