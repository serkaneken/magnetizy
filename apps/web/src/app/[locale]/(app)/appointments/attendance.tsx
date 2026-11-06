"use client";

import { whatsappNumber } from "@ai-asistan/engines/growth/sleeping";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { attendanceAction, rewardUsedAction, type AttendanceResult } from "./actions";

export interface AttendanceView {
  id: string;
  when: string;
  serviceSummary: string;
  customerName: string;
  /** "Ayşe brought them": coming unlocks Ayşe's reward */
  referredBy: string | null;
  /** Rewards this customer earned by bringing friends: given at the counter after the visit */
  rewardsDue: { referralId: string; friendName: string }[];
  referrerReward: string | null;
}

/** One past appointment: did the customer come? */
export function AttendanceRow({ item }: { item: AttendanceView }) {
  const t = useTranslations("Appointments.attendance");
  const locale = useLocale();
  const [result, setResult] = useState<{ attended: boolean; outcome: AttendanceResult } | null>(null);
  const [pending, startTransition] = useTransition();

  function mark(attended: boolean) {
    startTransition(async () => {
      setResult({ attended, outcome: await attendanceAction(locale, item.id, attended) });
    });
  }

  const earned = result && "ok" in result.outcome ? result.outcome.earned : null;
  const referrerPhone = earned ? whatsappNumber((earned.referrerPhone ?? "").replace(/\D/g, "")) : null;

  return (
    <li className="grid gap-2 p-4" data-testid="attendance-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {item.when} · {item.serviceSummary}
          </p>
          <p className="text-sm text-muted-foreground">
            {item.customerName}
            {item.referredBy && <> · 🎁 {t("referredBy", { name: item.referredBy })}</>}
          </p>
        </div>
        {!result || "error" in result.outcome ? (
          <div className="flex gap-2">
            <Button size="sm" disabled={pending} onClick={() => mark(true)}>
              ✓ {t("came")}
            </Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => mark(false)}>
              {t("noShow")}
            </Button>
          </div>
        ) : (
          <span role="status" className="text-sm text-muted-foreground">
            {result.attended ? `✓ ${t("markedCame")}` : t("markedNoShow")}
          </span>
        )}
      </div>
      {item.referrerReward &&
        item.rewardsDue.map((r) => (
          <RewardDue
            key={r.referralId}
            referralId={r.referralId}
            friendName={r.friendName}
            reward={item.referrerReward!}
          />
        ))}
      {result && "error" in result.outcome && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${result.outcome.error}`)}
        </p>
      )}
      {earned && (
        <div className="grid gap-2 rounded-lg bg-brand/10 p-3 text-sm" data-testid="referral-earned">
          <p>
            🎉{" "}
            {t("earned", { referrer: earned.referrerName, friend: earned.friendName, reward: earned.reward })}
          </p>
          {referrerPhone && (
            <a
              href={`https://wa.me/${referrerPhone}?text=${encodeURIComponent(
                t("earnedMessage", {
                  name: earned.referrerName.split(/\s+/)[0] ?? "",
                  friend: earned.friendName.split(/\s+/)[0] ?? "",
                  reward: earned.reward,
                }),
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="justify-self-start rounded-full bg-emerald-600 px-4 py-1.5 font-medium text-white hover:bg-emerald-700"
            >
              {t("tellReferrer", { name: earned.referrerName.split(/\s+/)[0] ?? "" })}
            </a>
          )}
        </div>
      )}
    </li>
  );
}

/** "Give Ayşe her reward": shown on her appointment until the business says it was given. */
export function RewardDue({
  referralId,
  friendName,
  reward,
}: {
  referralId: string;
  friendName: string;
  reward: string;
}) {
  const t = useTranslations("Appointments.attendance");
  const locale = useLocale();
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand/10 p-3 text-sm"
      data-testid="reward-due"
    >
      <span>🎁 {t("rewardDue", { friend: friendName, reward })}</span>
      {done ? (
        <span role="status" className="text-muted-foreground">
          ✓ {t("rewardGiven")}
        </span>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await rewardUsedAction(locale, referralId);
              if ("ok" in r) setDone(true);
            })
          }
        >
          {t("giveReward")}
        </Button>
      )}
    </div>
  );
}
