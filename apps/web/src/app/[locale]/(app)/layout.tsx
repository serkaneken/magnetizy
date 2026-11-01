import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";
import { AppNav } from "@/components/app-nav";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SignOutButton } from "@/components/sign-out-button";
import { Link } from "@/i18n/navigation";

export default function AppLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("Common");
  return (
    <div className="flex flex-1 flex-col bg-muted/30">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
        {/* Phones: logo and account on the first row, the full navigation on its own row below */}
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:h-14 sm:flex-nowrap sm:py-0">
          <Link href="/dashboard" className="flex shrink-0 items-center gap-2 font-semibold">
            <span className="grid size-7 place-items-center rounded-lg bg-brand text-sm text-brand-foreground">
              ✦
            </span>
            <span>{t("appName")}</span>
          </Link>
          {/* The active link needs the current path, which is only known at request time */}
          <Suspense fallback={<div className="order-last h-9 w-full sm:order-none sm:w-auto sm:flex-1" />}>
            <div className="order-last -mx-1 w-full min-w-0 sm:order-none sm:mx-0 sm:w-auto sm:flex-1">
              <AppNav />
            </div>
          </Suspense>
          <div className="ml-auto flex shrink-0 items-center gap-3 sm:ml-0">
            {/* Phones: the navigation gets the room; language stays on the landing and auth pages */}
            <span className="hidden sm:inline">
              <LocaleSwitcher />
            </span>
            <Link href="/account" className="text-sm text-muted-foreground hover:text-foreground">
              {t("account")}
            </Link>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-6">{children}</main>
    </div>
  );
}
