"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

export function LocaleSwitcher() {
  const t = useTranslations("Common");
  const pathname = usePathname();
  const other = useLocale() === "tr" ? "en" : "tr";
  return (
    <Link href={pathname} locale={other} className="text-sm text-muted-foreground hover:text-foreground">
      {t("language")}
    </Link>
  );
}
