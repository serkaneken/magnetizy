"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveReferralProgramAction } from "./actions";

const PRESETS = ["beauty", "cafe", "gym", "vet"] as const;

/** The two rewards, from a sector preset or the owner's own words, and the program switch. */
export function ProgramForm({
  initial,
  canEdit,
}: {
  initial: { friendReward: string; referrerReward: string } | null;
  /** Location staff see the program but do not change it */
  canEdit: boolean;
}) {
  const t = useTranslations("Referrals");
  const locale = useLocale();
  const [friend, setFriend] = useState(initial?.friendReward ?? "");
  const [referrer, setReferrer] = useState(initial?.referrerReward ?? "");
  const [saved, setSaved] = useState<"on" | "off" | null>(null);
  const [pending, startTransition] = useTransition();
  const on = initial !== null;

  function save(program: { friendReward: string; referrerReward: string } | null) {
    setSaved(null);
    startTransition(async () => {
      const result = await saveReferralProgramAction({ locale, program });
      if ("ok" in result) setSaved(program ? "on" : "off");
    });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    save({ friendReward: friend, referrerReward: referrer });
  }

  return (
    <form onSubmit={submit} className="grid gap-4" data-testid="referral-program">
      {canEdit && (
        <div className="grid gap-2">
          <p className="text-sm font-medium">{t("presetsTitle")}</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setFriend(t(`presets.${p}.friend`));
                  setReferrer(t(`presets.${p}.referrer`));
                }}
                className="rounded-full px-3 py-1 text-sm ring-1 ring-brand/40 hover:bg-brand/10"
              >
                {t(`presets.${p}.label`)}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="friend-reward">{t("friendReward")}</Label>
          <Input
            id="friend-reward"
            required
            minLength={2}
            maxLength={120}
            disabled={!canEdit}
            placeholder={t("presets.beauty.friend")}
            value={friend}
            onChange={(e) => setFriend(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="referrer-reward">{t("referrerReward")}</Label>
          <Input
            id="referrer-reward"
            required
            minLength={2}
            maxLength={120}
            disabled={!canEdit}
            placeholder={t("presets.beauty.referrer")}
            value={referrer}
            onChange={(e) => setReferrer(e.target.value)}
          />
        </div>
      </div>
      {friend.trim() && referrer.trim() && (
        <div className="grid gap-1 rounded-xl bg-muted p-3 text-sm">
          <span className="text-xs text-muted-foreground">{t("previewTitle")}</span>
          <p data-testid="referral-preview">
            {t("preview", { friend: friend.trim(), you: referrer.trim() })}
          </p>
        </div>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {on ? t("save") : `🎁 ${t("turnOn")}`}
          </Button>
          {on && (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => save(null)}>
              {t("turnOff")}
            </Button>
          )}
          {saved && (
            <span role="status" className="text-sm text-muted-foreground">
              {saved === "on" ? `✓ ${t("savedOn")}` : t("savedOff")}
            </span>
          )}
        </div>
      )}
    </form>
  );
}
