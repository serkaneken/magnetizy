"use client";

import { useLocale, useTranslations } from "next-intl";
import { Suspense } from "react";
import { Link, usePathname } from "@/i18n/navigation";

function LocaleLink() {
  const t = useTranslations("Common");
  const pathname = usePathname();
  const other = useLocale() === "tr" ? "en" : "tr";
  return (
    <Link href={pathname} locale={other} className="text-sm text-muted-foreground hover:text-foreground">
      {t("language")}
    </Link>
  );
}

/** The current path is only known at request time on dynamic routes, so it streams in. */
export function LocaleSwitcher() {
  return (
    <Suspense fallback={<span className="w-12" />}>
      <LocaleLink />
    </Suspense>
  );
}
