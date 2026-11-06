"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

const ITEMS = [
  { href: "/dashboard", key: "dashboard" },
  { href: "/inbox", key: "inbox" },
  { href: "/appointments", key: "appointments" },
  { href: "/open-slots", key: "openSlots" },
  { href: "/referrals", key: "referrals" },
  { href: "/results", key: "results" },
  { href: "/settings", key: "settings" },
] as const;

/** Main navigation; the current section is highlighted. Scrolls sideways on phones. */
export function AppNav() {
  const t = useTranslations("AppNav");
  const pathname = usePathname();
  return (
    <nav className="flex min-w-0 items-center gap-1 overflow-x-auto text-sm whitespace-nowrap">
      {ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-full px-3 py-1.5 transition-colors",
              active
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {t(item.key)}
          </Link>
        );
      })}
    </nav>
  );
}
