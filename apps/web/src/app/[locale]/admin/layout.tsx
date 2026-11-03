import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SignOutButton } from "@/components/sign-out-button";
import { Link } from "@/i18n/navigation";

// Navigation only: every admin page and action checks the founder role itself
export default function AdminLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("Admin");
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-3">
        <Link href="/admin" className="flex shrink-0 items-center gap-2 font-semibold">
          <BrandMark className="size-6" />
          {t("title")}
        </Link>
        {/* Phones: the links get their own full-width row under the title and account buttons */}
        <nav className="order-last flex w-full min-w-0 items-center gap-4 overflow-x-auto text-sm whitespace-nowrap sm:order-none sm:mr-auto sm:w-auto">
          <Link href="/admin/playbook" className="text-muted-foreground hover:text-foreground">
            {t("playbook.nav")}
          </Link>
          <Link href="/admin/prospects" className="text-muted-foreground hover:text-foreground">
            {t("nav.prospects")}
          </Link>
          <Link href="/admin/sleeping" className="text-muted-foreground hover:text-foreground">
            {t("nav.sleeping")}
          </Link>
          <Link href="/dashboard" className="text-muted-foreground hover:text-foreground">
            {t("nav.app")}
          </Link>
        </nav>
        <div className="flex shrink-0 items-center gap-3">
          <LocaleSwitcher />
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 p-4">{children}</main>
    </div>
  );
}
