"use client";

import type { MysteryTest, WebsiteScan } from "@ai-asistan/engines/founder";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveMysteryTestAction, scanProspectWebsiteAction, type AssessmentActionState } from "./actions";

const SIGNALS = [
  "whatsapp",
  "chatWidget",
  "onlineBooking",
  "prices",
  "openingHours",
  "mobileFriendly",
  "phoneLink",
  "instagram",
  "https",
] as const;
const CHANNELS = ["whatsapp", "instagram", "phone", "website"] as const;

export function WebsiteScanForm({
  prospectId,
  website,
  scan,
}: {
  prospectId: string;
  website: string | null;
  scan: WebsiteScan | null;
}) {
  const t = useTranslations("Admin.assessment");
  const locale = useLocale();
  const [value, setValue] = useState(website ?? "");
  const [state, setState] = useState<AssessmentActionState>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => setState(await scanProspectWebsiteAction(locale, prospectId, value)));
  }

  return (
    <section className="grid gap-3">
      <h3 className="font-medium">{t("websiteTitle")}</h3>
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <Label htmlFor="prospect-website">{t("websiteLabel")}</Label>
          <Input
            id="prospect-website"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t("websitePlaceholder")}
            maxLength={300}
          />
        </div>
        <Button type="submit" disabled={pending}>
          {value.trim() ? t("scan") : t("noWebsite")}
        </Button>
      </form>
      {state?.error === "invalid_url" && <p className="text-sm text-destructive">{t("invalidUrl")}</p>}
      {scan && (
        <div className="grid gap-2">
          <ul className="grid gap-1 text-sm sm:grid-cols-3">
            {SIGNALS.map((s) => (
              <li key={s} className={scan.signals[s] ? "" : "text-destructive"}>
                {scan.signals[s] ? "✓" : "✗"} {t(`signals.${s}`)}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {t("scannedAt", { date: new Date(scan.scannedAt).toLocaleString(locale) })}
          </p>
        </div>
      )}
    </section>
  );
}

/** "2026-10-27T22:40" in the browser's local time, for datetime-local inputs. */
function nowLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function MysteryTestForm({
  prospectId,
  test,
  instructions,
}: {
  prospectId: string;
  test: MysteryTest | null;
  /** The sector's ready-made question and how to use the result; replaces the generic hint. */
  instructions?: string;
}) {
  const t = useTranslations("Admin.assessment");
  const locale = useLocale();
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>(test?.channel ?? "whatsapp");
  const [sentAt, setSentAt] = useState(test?.sentAt.slice(0, 16) ?? "");
  const [noReply, setNoReply] = useState(test ? test.repliedAt === null : false);
  const [repliedAt, setRepliedAt] = useState(test?.repliedAt?.slice(0, 16) ?? "");
  const [question, setQuestion] = useState(test?.question ?? "");
  const [state, setState] = useState<AssessmentActionState>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () =>
      setState(
        await saveMysteryTestAction(locale, prospectId, {
          channel,
          sentAt,
          repliedAt: noReply ? null : repliedAt,
          question: question || undefined,
        }),
      ),
    );
  }

  return (
    <section className="grid gap-3">
      <h3 className="font-medium">{t("mysteryTitle")}</h3>
      {instructions ? (
        <p className="rounded-lg bg-muted/60 p-3 text-sm">{instructions}</p>
      ) : (
        <p className="text-sm text-muted-foreground">{t("mysteryHint")}</p>
      )}
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="mystery-channel">{t("channel")}</Label>
          <select
            id="mystery-channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as (typeof CHANNELS)[number])}
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
          >
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {t(`channels.${c}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="mystery-sent">{t("sentAt")}</Label>
          <Input
            id="mystery-sent"
            type="datetime-local"
            value={sentAt}
            max={nowLocal()}
            onChange={(e) => setSentAt(e.target.value)}
            required
          />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            checked={noReply}
            onChange={(e) => setNoReply(e.target.checked)}
            className="size-4 accent-primary"
          />
          {t("noReply")}
        </label>
        {!noReply && (
          <div className="grid gap-1.5">
            <Label htmlFor="mystery-replied">{t("repliedAt")}</Label>
            <Input
              id="mystery-replied"
              type="datetime-local"
              value={repliedAt}
              min={sentAt || undefined}
              onChange={(e) => setRepliedAt(e.target.value)}
              required
            />
          </div>
        )}
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor="mystery-question">{t("question")}</Label>
          <Input
            id="mystery-question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
          />
        </div>
        {state?.error === "invalid_test" && (
          <p role="alert" className="text-sm text-destructive sm:col-span-2">
            {t("invalidTest")}
          </p>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={pending}>
            {t("saveTest")}
          </Button>
          {test && (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                startTransition(async () => setState(await saveMysteryTestAction(locale, prospectId, null)))
              }
            >
              {t("clearTest")}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
