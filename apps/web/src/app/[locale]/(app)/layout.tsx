import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SignOutButton } from "@/components/sign-out-button";
import { Link } from "@/i18n/navigation";

export default function AppLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("Common");
  const ts = useTranslations("Settings.nav");
  const ti = useTranslations("Inbox");
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <nav className="flex min-w-0 items-center gap-4 overflow-x-auto text-sm whitespace-nowrap">
          <Link href="/dashboard" className="font-semibold">
            {t("appName")}
          </Link>
          <Link href="/dashboard" className="text-muted-foreground hover:text-foreground">
            {ts("dashboard")}
          </Link>
          <Link href="/inbox" className="text-muted-foreground hover:text-foreground">
            {ti("nav")}
          </Link>
          <Link href="/settings" className="text-muted-foreground hover:text-foreground">
            {ts("settings")}
          </Link>
        </nav>
        <div className="flex items-center gap-3">
          <LocaleSwitcher />
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 p-4">{children}</main>
    </div>
  );
}
