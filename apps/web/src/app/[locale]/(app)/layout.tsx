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
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-4 px-4">
          <Link href="/dashboard" className="flex shrink-0 items-center gap-2 font-semibold">
            <span className="grid size-7 place-items-center rounded-lg bg-brand text-sm text-brand-foreground">
              ✦
            </span>
            <span className="hidden sm:inline">{t("appName")}</span>
          </Link>
          {/* The active link needs the current path, which is only known at request time */}
          <Suspense fallback={<div className="flex-1" />}>
            <div className="min-w-0 flex-1">
              <AppNav />
            </div>
          </Suspense>
          <div className="flex shrink-0 items-center gap-3">
            {/* Phones: the navigation gets the room; language stays on the landing and auth pages */}
            <span className="hidden sm:inline">
              <LocaleSwitcher />
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-6">{children}</main>
    </div>
  );
}
