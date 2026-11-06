"use client";

import { whatsappNumber } from "@ai-asistan/engines/growth/sleeping";
import { cn } from "cn";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { decideAction, dismissAction, type DecideResult } from "./actions";
import { RewardDue } from "./attendance";

export interface AppointmentView {
  id: string;
  status: "pending" | "confirmed";
  customerName: string;
  phone: string | null;
  serviceSummary: string;
  when: string;
  value: string | null;
  locationName: string | null;
  conversationId: string | null;
  /** Came from the business's web page (chat or form): the customer may never look there again */
  fromWeb: boolean;
  isAfterHours: boolean;
  expired: boolean;
  /** Formatted time of the customer's confirmed appointment this request would replace */
  replaces: string | null;
  /** First name of the customer who brought this one, and what the friend gets */
  referredBy: string | null;
  friendReward: string | null;
  /** Rewards this customer earned by bringing friends */
  rewardsDue: { referralId: string; friendName: string }[];
  referrerReward: string | null;
}

export function AppointmentCard({ item }: { item: AppointmentView }) {
  const t = useTranslations("Appointments");
  const locale = useLocale();
  const [result, setResult] = useState<DecideResult | null>(null);
  const [decided, setDecided] = useState<"confirm" | "decline" | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [pending, startTransition] = useTransition();

  function decide(decision: "confirm" | "decline") {
    startTransition(async () => {
      setDecided(decision);
      setResult(await decideAction({ locale, appointmentId: item.id, decision }));
    });
  }

  return (
    <li
      data-testid={`appointment-${item.status}`}
      className={cn(
        "grid gap-3 rounded-2xl p-4 ring-1",
        item.status === "pending" ? "bg-brand/5 ring-brand/30" : "ring-foreground/10",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <p className="font-semibold">{item.when}</p>
          <p className="text-sm">
            {item.serviceSummary}
            {item.value && <span className="text-muted-foreground"> · {item.value}</span>}
          </p>
          <p className="text-sm text-muted-foreground">
            {item.customerName}
            {item.phone && (
              <>
                {" · "}
                <a href={`tel:+${item.phone.replace(/^0/, "90")}`} className="underline underline-offset-4">
                  {item.phone}
                </a>
              </>
            )}
            {item.locationName && <> · {item.locationName}</>}
          </p>
        </div>
        {item.isAfterHours && (
          <span className="rounded-full bg-brand/15 px-2 py-0.5 text-xs font-medium text-brand">
            🌙 {t("afterHours")}
          </span>
        )}
      </div>

      {item.referredBy && (
        <p className="rounded-lg bg-brand/10 p-3 text-sm" data-testid="appointment-referred">
          🎁{" "}
          {item.friendReward
            ? t("referredWithReward", { name: item.referredBy, reward: item.friendReward })
            : t("referred", { name: item.referredBy })}
        </p>
      )}
      {item.referrerReward &&
        item.rewardsDue.map((r) => (
          <RewardDue
            key={r.referralId}
            referralId={r.referralId}
            friendName={r.friendName}
            reward={item.referrerReward!}
          />
        ))}
      {item.replaces && !item.expired && (
        <p className="rounded-lg bg-amber-500/10 p-3 text-sm" data-testid="appointment-reschedule">
          {t("reschedule", { when: item.replaces })}
        </p>
      )}
      {item.expired && !dismissed && (
        <div className="grid gap-2 rounded-lg bg-amber-500/10 p-3 text-sm" data-testid="appointment-expired">
          <p>
            {item.phone ? t("expired", { phone: item.phone }) : t("expiredNoPhone")}
            {!item.phone && item.conversationId && (
              <>
                {" "}
                <Link href={`/inbox/${item.conversationId}`} className="underline underline-offset-4">
                  {t("openChat")}
                </Link>
              </>
            )}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            className="justify-self-start"
            onClick={() =>
              startTransition(async () => {
                const r = await dismissAction(locale, item.id);
                if ("ok" in r) setDismissed(true);
                else setResult(r);
              })
            }
          >
            {t("dismiss")}
          </Button>
        </div>
      )}
      {dismissed ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("dismissed")}
        </p>
      ) : item.expired ? null : result && "ok" in result ? (
        <div className="grid gap-2">
          <p role="status" className="text-sm">
            {result.notified ? `✓ ${t("notified")}` : t("callCustomer", { phone: result.phone ?? "-" })}
          </p>
          {item.fromWeb && decided && whatsappNumber(result.phone ?? "") && (
            // The page's chat holds the answer, but a phone message is what the customer will see
            <a
              href={`https://wa.me/${whatsappNumber(result.phone ?? "")}?text=${encodeURIComponent(
                [
                  t(decided === "confirm" ? "whatsappConfirm" : "whatsappDecline", {
                    name: item.customerName.split(/\s+/)[0] ?? "",
                    service: item.serviceSummary,
                    when: item.when,
                  }),
                  // The customer's own "bring a friend" link travels with the confirmation
                  decided === "confirm" && result.referralLink
                    ? t("whatsappReferral", { link: result.referralLink })
                    : null,
                ]
                  .filter(Boolean)
                  .join("\n\n"),
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="justify-self-start rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
              data-testid="appointment-whatsapp"
            >
              {t("whatsappTell")}
            </a>
          )}
        </div>
      ) : (
        item.status === "pending" && (
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={pending} onClick={() => decide("confirm")}>
              {t("confirm")}
            </Button>
            <Button variant="outline" disabled={pending} onClick={() => decide("decline")}>
              {t("decline")}
            </Button>
            {item.conversationId && (
              <Link
                href={`/inbox/${item.conversationId}`}
                className="text-sm text-muted-foreground underline-offset-4 hover:underline"
              >
                {t("openChat")}
              </Link>
            )}
          </div>
        )
      )}
      {result && "error" in result && (
        <p role="alert" className="text-sm text-destructive">
          {t(
            result.error === "already_decided"
              ? "alreadyDecided"
              : result.error === "past"
                ? "pastError"
                : "error",
          )}
        </p>
      )}
    </li>
  );
}
