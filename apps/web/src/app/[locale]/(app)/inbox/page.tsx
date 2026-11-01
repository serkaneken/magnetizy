import { withTenant } from "@ai-asistan/db";
import { listInbox, type InboxItem } from "@ai-asistan/engines/messaging";
import { cn } from "cn";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import { pushConfig } from "@ai-asistan/engines/notifications";
import { PushToggle } from "@/components/push-toggle";
import { requireOrganization } from "@/lib/session";
import { AutoRefresh } from "./auto-refresh";

export default function InboxPage() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}

const STATE_STYLE: Record<InboxItem["state"], string> = {
  waiting: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  mine: "bg-brand/15 text-brand",
  assistant: "bg-muted text-muted-foreground",
  closed: "bg-muted text-muted-foreground",
};

async function Inbox() {
  const t = await getTranslations("Inbox");
  const locale = await getLocale();
  const { tenant } = await requireOrganization();
  const push = pushConfig();
  const items = await withTenant(tenant, (db) => listInbox(db));
  const waiting = items.filter((i) => i.state === "waiting");
  const others = items.filter((i) => i.state !== "waiting");
  // Location names only matter to businesses with more than one location
  const multiLocation = new Set(items.map((i) => i.locationName)).size > 1;
  const time = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  const row = (item: InboxItem) => (
    <li key={item.id}>
      <Link
        href={`/inbox/${item.id}`}
        data-testid="inbox-item"
        className="grid gap-1 rounded-xl p-3 ring-1 ring-foreground/10 hover:bg-muted/50"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="truncate font-medium">
            {item.contactName ?? t("visitor")}
            {multiLocation && (
              <span className="font-normal text-muted-foreground"> · {item.locationName}</span>
            )}
          </span>
          <span
            className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", STATE_STYLE[item.state])}
          >
            {t(`states.${item.state}`)}
          </span>
        </span>
        <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="truncate">{item.lastMessage}</span>
          {item.lastMessageAt && <span className="shrink-0 text-xs">{time.format(item.lastMessageAt)}</span>}
        </span>
      </Link>
    </li>
  );

  return (
    <div className="grid gap-6">
      <AutoRefresh />
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      {push && <PushToggle publicKey={push.publicKey} />}
      {items.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <section className="grid gap-2">
            <h2 className="font-medium">{t("waitingTitle", { count: waiting.length })}</h2>
            {waiting.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noneWaiting")}</p>
            ) : (
              <ul className="grid gap-2">{waiting.map(row)}</ul>
            )}
          </section>
          {others.length > 0 && (
            <section className="grid gap-2">
              <h2 className="font-medium">{t("othersTitle")}</h2>
              <ul className="grid gap-2">{others.map(row)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
