"use client";

import {
  analyzeCustomers,
  COLUMN_KEYS,
  detectColumns,
  parseCsv,
  SLEEP_PROFILES,
  type Cell,
  type ColumnKey,
  type ColumnMap,
  type SleepProfile,
} from "@ai-asistan/engines/growth/sleeping";
import { parsePriceToMinor } from "@ai-asistan/shared";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 50_000;

interface Sheet {
  fileName: string;
  header: string[];
  rows: Cell[][];
}

function money(minor: number): string {
  return `${Math.round(minor / 100).toLocaleString("tr-TR")} TL`;
}

/** The header is the first row with at least two filled cells; data follows it. */
function splitHeader(all: Cell[][]): Pick<Sheet, "header" | "rows"> | null {
  const at = all.findIndex((r) => r.filter((c) => c !== null && String(c).trim()).length >= 2);
  if (at === -1) return null;
  return {
    header: (all[at] ?? []).map((c) => String(c ?? "").trim()),
    rows: all.slice(at + 1, at + 1 + MAX_ROWS),
  };
}

async function readFile(file: File): Promise<Cell[][]> {
  if (/\.(csv|txt)$/i.test(file.name)) return parseCsv(await file.text());
  // Loaded on demand: most visitors of the page never open a file
  const { readSheet } = await import("read-excel-file/browser");
  return (await readSheet(file)) as unknown as Cell[][];
}

/**
 * "Who stopped coming, and what is it worth?" from the business's own customer list. The file
 * is read in this browser only: nothing is uploaded or stored.
 */
/** Turns the top list into invitations: each customer gets a ready WhatsApp message to send. */
export interface SleepingInvite {
  /** The message for one customer, from their first name */
  message: (firstName: string) => string;
}

export function SleepingReport({
  defaultProfile,
  invite,
}: {
  defaultProfile: SleepProfile;
  invite?: SleepingInvite;
}) {
  const t = useTranslations("Sleeping");
  const [sent, setSent] = useState<Set<number>>(new Set());
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [profile, setProfile] = useState<SleepProfile>(defaultProfile);
  const [ticket, setTicket] = useState("");
  const [error, setError] = useState<"too_big" | "unreadable" | "empty" | null>(null);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) return setError("too_big");
    setReading(true);
    try {
      const parts = splitHeader(await readFile(file));
      if (!parts || !parts.rows.length) return setError("empty");
      setSheet({ fileName: file.name, ...parts });
      setMap(detectColumns(parts.header));
    } catch {
      setError("unreadable");
    } finally {
      setReading(false);
    }
  }

  // On a slow phone the file can be picked before the page is interactive; read it once we are
  useEffect(() => {
    const picked = fileInput.current?.files?.[0];
    if (picked) void onFile(picked);
    // Only on mount: later picks go through onChange
  }, []);

  const enteredTicket = ticket.trim() ? parsePriceToMinor(ticket) : null;
  const report = useMemo(
    () =>
      sheet && map
        ? analyzeCustomers(sheet.rows, map, { now: new Date(), profile, averageTicketMinor: enteredTicket })
        : null,
    [sheet, map, profile, enteredTicket],
  );
  const rhythm = SLEEP_PROFILES[profile];

  return (
    <div className="grid gap-5">
      <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
        <div className="grid gap-1">
          <Label htmlFor="sleeping-file" className="text-base">
            {t("fileLabel")}
          </Label>
          <p className="text-sm text-muted-foreground">{t("fileHint")}</p>
        </div>
        <Input
          id="sleeping-file"
          ref={fileInput}
          type="file"
          accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <p className="text-xs text-muted-foreground">🔒 {t("privacy")}</p>
        {reading && <p className="text-sm text-muted-foreground">{t("reading")}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${error}`)}
          </p>
        )}
      </section>

      {sheet && map && report && (
        <>
          <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="sleeping-profile">{t("profileLabel")}</Label>
                <select
                  id="sleeping-profile"
                  value={profile}
                  onChange={(e) => setProfile(e.target.value as SleepProfile)}
                  className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                >
                  {(Object.keys(SLEEP_PROFILES) as SleepProfile[]).map((p) => (
                    <option key={p} value={p}>
                      {t(`profiles.${p}`)}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  {t("rhythm", { sleep: rhythm.sleepDays, lost: rhythm.lostDays })}
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="sleeping-ticket">{t("ticketLabel")}</Label>
                <Input
                  id="sleeping-ticket"
                  inputMode="decimal"
                  placeholder={
                    report.averageTicketSource === "list" && report.averageTicketMinor
                      ? money(report.averageTicketMinor)
                      : "750"
                  }
                  value={ticket}
                  onChange={(e) => setTicket(e.target.value)}
                  className="w-40"
                />
                <p className="text-xs text-muted-foreground">
                  {report.averageTicketSource === "list" && !ticket ? t("ticketFromList") : t("ticketHint")}
                </p>
              </div>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">
                {t("columnsSummary", { file: sheet.fileName, rows: sheet.rows.length })}
              </summary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {COLUMN_KEYS.map((key: ColumnKey) => (
                  <label key={key} className="grid gap-1">
                    <span className="text-xs text-muted-foreground">{t(`columns.${key}`)}</span>
                    <select
                      value={map[key] ?? ""}
                      onChange={(e) =>
                        setMap({ ...map, [key]: e.target.value === "" ? null : Number(e.target.value) })
                      }
                      className="h-8 rounded-lg border border-input bg-background px-2"
                      data-testid={`column-${key}`}
                    >
                      <option value="">{t("noColumn")}</option>
                      {sheet.header.map((h, i) => (
                        <option key={i} value={i}>
                          {h || t("unnamed", { n: i + 1 })}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
          </section>

          {report.dated === 0 ? (
            <p role="alert" className="rounded-2xl bg-amber-500/10 p-5 text-sm">
              {t("noDates")}
            </p>
          ) : (
            <>
              <section
                className="grid gap-2 rounded-2xl bg-brand p-6 text-brand-foreground sm:p-8"
                data-testid="sleeping-headline"
              >
                <p className="text-2xl leading-snug font-semibold text-balance sm:text-3xl">
                  {t("headline", {
                    total: report.customers,
                    away: report.sleeping + report.lost,
                    days: rhythm.sleepDays,
                  })}
                </p>
                {report.sleepingValueMinor !== null && report.sleeping > 0 && (
                  <>
                    <p className="text-lg opacity-95">
                      {t("value", { sleeping: report.sleeping, value: money(report.sleepingValueMinor) })}
                    </p>
                    <p className="text-xs opacity-75">
                      {t("formula", {
                        count: report.sleeping,
                        ticket: money(report.averageTicketMinor ?? 0),
                      })}
                    </p>
                  </>
                )}
              </section>

              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: t("tiles.active"), value: report.active },
                  { label: t("tiles.sleeping"), value: report.sleeping },
                  { label: t("tiles.lost", { days: rhythm.lostDays }), value: report.lost },
                ].map((tile) => (
                  <div
                    key={tile.label}
                    className="grid gap-0.5 rounded-xl bg-background p-4 ring-1 ring-foreground/10"
                  >
                    <span className="text-2xl font-semibold tabular-nums sm:text-3xl">{tile.value}</span>
                    <span className="text-xs text-muted-foreground">{tile.label}</span>
                  </div>
                ))}
              </div>
              {report.dated < report.customers && (
                <p className="text-xs text-muted-foreground">
                  {t("undated", { count: report.customers - report.dated })}
                </p>
              )}

              {report.top.length > 0 && (
                <section className="grid gap-3 rounded-2xl bg-background p-5 ring-1 ring-foreground/10">
                  <div>
                    <h2 className="font-medium">{t("topTitle")}</h2>
                    <p className="text-sm text-muted-foreground">{t("topHint")}</p>
                  </div>
                  <ol className="grid gap-2" data-testid="sleeping-top">
                    {report.top.map((c, i) => (
                      <li
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm"
                      >
                        <span className="font-medium">
                          {c.name}
                          {c.petName && (
                            <span className="font-normal text-muted-foreground"> · {c.petName}</span>
                          )}
                        </span>
                        <span className="text-muted-foreground">
                          {t("daysAway", { days: c.daysAway })}
                          {c.spendMinor !== null && <> · {money(c.spendMinor)}</>}
                          {c.phoneHint && <> · {c.phoneHint}</>}
                        </span>
                        {invite && c.whatsapp && (
                          // Sent from the owner's own WhatsApp: no number or message reaches us
                          <a
                            href={`https://wa.me/${c.whatsapp}?text=${encodeURIComponent(invite.message(c.name.split(/\s+/)[0] ?? ""))}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => setSent((prev) => new Set(prev).add(i))}
                            className={
                              sent.has(i)
                                ? "w-full rounded-full px-3 py-1 text-center text-xs text-muted-foreground ring-1 ring-foreground/15 sm:w-auto"
                                : "w-full rounded-full bg-emerald-600 px-3 py-1 text-center text-xs font-medium text-white hover:bg-emerald-700 sm:w-auto"
                            }
                            data-testid="invite-link"
                          >
                            {sent.has(i) ? `✓ ${t("inviteSent")}` : t("invite")}
                          </a>
                        )}
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {report.birthdaysNext30Days > 0 && (
                <p className="rounded-2xl bg-background p-5 text-sm ring-1 ring-foreground/10">
                  🎂 {t("birthdays", { count: report.birthdaysNext30Days })}
                </p>
              )}
              <p className="text-sm text-muted-foreground">{t("next")}</p>
            </>
          )}
        </>
      )}
    </div>
  );
}
