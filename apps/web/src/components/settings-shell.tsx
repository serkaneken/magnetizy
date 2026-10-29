import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "cn";

export const SETTINGS_TABS = ["business", "sector", "knowledge", "channel", "google", "test"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function SettingsShell({ tab, children }: { tab: SettingsTab; children: ReactNode }) {
  const t = useTranslations("Settings");
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <nav className="flex gap-1 overflow-x-auto rounded-lg bg-muted p-1 text-sm whitespace-nowrap">
        {SETTINGS_TABS.map((key) => (
          <Link
            key={key}
            href={`/settings/${key}`}
            aria-current={key === tab ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-muted-foreground",
              key === tab && "bg-background font-medium text-foreground shadow-sm",
            )}
          >
            {t(`tabs.${key}`)}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
