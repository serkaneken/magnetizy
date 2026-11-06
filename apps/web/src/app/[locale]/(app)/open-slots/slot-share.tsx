"use client";

import type { SleepProfile } from "@ai-asistan/engines/growth/sleeping";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { SleepingReport } from "@/components/sleeping-report";
import { Button } from "@/components/ui/button";
import { closeOpenSlotAction } from "./actions";

export interface ShareableSlot {
  id: string;
  /** "8 Kasım Pazar 11:00" */
  when: string;
  serviceName: string;
  link: string;
}

/** Share one free time: to a WhatsApp chat or status, as a copied link, or take it back. */
export function SlotShare({
  slot,
  businessName,
  canClose,
}: {
  slot: ShareableSlot;
  businessName: string;
  canClose: boolean;
}) {
  const t = useTranslations("OpenSlots");
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const text = t("statusMessage", {
    business: businessName,
    when: slot.when,
    service: slot.serviceName,
    link: slot.link,
  });

  async function copy() {
    try {
      await navigator.clipboard.writeText(slot.link);
      setCopied(true);
    } catch {
      // Clipboard blocked: the link is selectable in the field below
    }
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {/* No number: WhatsApp asks which chat, group or status to send it to */}
        <a
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
        >
          {t("shareWhatsApp")}
        </a>
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? `✓ ${t("copied")}` : t("copy")}
        </Button>
        {canClose && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => startTransition(async () => void (await closeOpenSlotAction(locale, slot.id)))}
          >
            {t("close")}
          </Button>
        )}
      </div>
      <input
        readOnly
        aria-label={t("linkLabel")}
        value={slot.link}
        onFocus={(e) => e.target.select()}
        className="w-full truncate rounded-md bg-muted px-2 py-1 font-mono text-xs text-muted-foreground"
      />
    </div>
  );
}

/**
 * Invite sleeping customers from the business's own list to a free time. The file is read in
 * this browser; each invitation opens the owner's WhatsApp with the message ready to send.
 */
export function SlotInvite({
  slots,
  businessName,
  defaultProfile,
}: {
  slots: ShareableSlot[];
  businessName: string;
  defaultProfile: SleepProfile;
}) {
  const t = useTranslations("OpenSlots");
  const [slotId, setSlotId] = useState(slots[0]?.id ?? "");
  const slot = slots.find((s) => s.id === slotId) ?? slots[0];
  if (!slot) return null;
  return (
    <div className="grid gap-4">
      {slots.length > 1 && (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">{t("inviteFor")}</span>
          <select
            value={slot.id}
            onChange={(e) => setSlotId(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2"
          >
            {slots.map((s) => (
              <option key={s.id} value={s.id}>
                {s.when} · {s.serviceName}
              </option>
            ))}
          </select>
        </label>
      )}
      {/* A new slot starts a fresh "sent" list */}
      <SleepingReport
        key={slot.id}
        defaultProfile={defaultProfile}
        invite={{
          message: (name) =>
            t("inviteMessage", {
              name,
              when: slot.when,
              service: slot.serviceName,
              link: slot.link,
              business: businessName,
            }),
        }}
      />
    </div>
  );
}
