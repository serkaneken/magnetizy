import { parsePriceToMinor } from "@ai-asistan/shared";

/**
 * "Sleeping customers": from a business's own customer list (an Excel or CSV export from
 * whatever system it uses), who has stopped coming and what that is worth. Pure functions:
 * they run in the browser, so the list never leaves the device.
 */

export type Cell = string | number | boolean | Date | null;

export const COLUMN_KEYS = ["name", "phone", "lastVisit", "spend", "visits", "birthday", "petName"] as const;
export type ColumnKey = (typeof COLUMN_KEYS)[number];
/** Column index per field; null when the list has no such column. */
export type ColumnMap = Record<ColumnKey, number | null>;

// Header words owners' systems use, lowercased and without Turkish accents
const HEADER_HINTS: Record<ColumnKey, string[]> = {
  name: [
    "ad soyad",
    "adi soyadi",
    "musteri adi",
    "musteri",
    "hasta sahibi",
    "sahip",
    "uye adi",
    "uye",
    "isim",
    "ad",
    "name",
    "customer",
  ],
  phone: ["telefon", "tel", "gsm", "cep", "mobil", "phone", "mobile"],
  lastVisit: [
    "son ziyaret",
    "son gelis",
    "son islem",
    "son randevu",
    "son giris",
    "son tarih",
    "son alisveris",
    "last visit",
    "last seen",
    "tarih",
    "date",
  ],
  spend: [
    "toplam harcama",
    "harcama",
    "toplam tutar",
    "tutar",
    "ciro",
    "odeme",
    "toplam",
    "spend",
    "amount",
    "total",
  ],
  visits: [
    "ziyaret sayisi",
    "gelis sayisi",
    "islem sayisi",
    "randevu sayisi",
    "ziyaret",
    "adet",
    "visits",
    "count",
  ],
  birthday: ["dogum tarihi", "dogum gunu", "dogum", "birthday", "birth date"],
  petName: ["hayvan adi", "hasta adi", "pet adi", "evcil", "pet", "patient"],
};

function normalizeHeader(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/[ıİ]/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Guesses which column is which from the header row. More specific hints win ("son ziyaret"
 * before "tarih"), and a column is used for one field only. The owner can correct it.
 */
export function detectColumns(header: Cell[]): ColumnMap {
  const names = header.map((h) => normalizeHeader(String(h ?? "")));
  const map = Object.fromEntries(COLUMN_KEYS.map((k) => [k, null])) as ColumnMap;
  const taken = new Set<number>();
  const candidates: { key: ColumnKey; index: number; score: number }[] = [];
  for (const key of COLUMN_KEYS) {
    HEADER_HINTS[key].forEach((hint, rank) => {
      names.forEach((name, index) => {
        const exact = name === hint;
        const contains = name.includes(hint) && hint.length >= 3;
        if (exact || contains) {
          // Earlier hints are more specific; exact beats contains; longer hints are surer
          candidates.push({ key, index, score: (exact ? 1000 : 500) - rank * 10 + hint.length });
        }
      });
    });
  }
  for (const c of candidates.sort((a, b) => b.score - a.score)) {
    if (map[c.key] !== null || taken.has(c.index)) continue;
    map[c.key] = c.index;
    taken.add(c.index);
  }
  return map;
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

/** Excel dates, JS dates, "12.03.2025", "12/03/2025 14:30", "2025-03-12". Null when not a date. */
export function parseCellDate(cell: Cell): Date | null {
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? null : cell;
  if (typeof cell === "number") {
    // Excel serial day numbers for plausible years (1990-2100)
    if (cell < 32874 || cell > 73051) return null;
    return new Date(EXCEL_EPOCH + Math.round(cell * 86_400_000));
  }
  if (typeof cell !== "string") return null;
  const s = cell.trim();
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s);
  if (m) return validDate(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

function validDate(year: number, month: number, day: number): Date | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? d : null;
}

function cellMinor(cell: Cell): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) && cell >= 0 ? Math.round(cell * 100) : null;
  if (typeof cell === "string" && cell.trim()) return parsePriceToMinor(cell);
  return null;
}

function cellCount(cell: Cell): number | null {
  const n = typeof cell === "number" ? cell : typeof cell === "string" ? Number(cell.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** When a customer counts as sleeping and as lost, by how often the sector's customers return. */
export const SLEEP_PROFILES = {
  beauty: { sleepDays: 45, lostDays: 120 },
  vet: { sleepDays: 180, lostDays: 365 },
  gym: { sleepDays: 21, lostDays: 60 },
  restaurant: { sleepDays: 45, lostDays: 120 },
  clinic: { sleepDays: 180, lostDays: 365 },
  other: { sleepDays: 60, lostDays: 180 },
} as const;
export type SleepProfile = keyof typeof SLEEP_PROFILES;

export interface SleepingCustomer {
  name: string;
  /** Last digits only: the report may be shown on someone else's screen during a visit */
  phoneHint: string | null;
  /**
   * The number for a WhatsApp link (country code, digits only), so the owner can invite the
   * customer from their own phone. Never shown as text; the list stays in the browser.
   */
  whatsapp: string | null;
  petName: string | null;
  daysAway: number;
  spendMinor: number | null;
}

export interface SleepingReport {
  /** Rows with a name or phone */
  customers: number;
  /** Of those, rows whose last visit could be read */
  dated: number;
  active: number;
  sleeping: number;
  lost: number;
  /** Per visit, from the list (spend ÷ visits, or the typical spend), or as the owner entered it */
  averageTicketMinor: number | null;
  averageTicketSource: "list" | "entered" | null;
  /** If every sleeping customer came back once: sleeping × average ticket. Not a forecast. */
  sleepingValueMinor: number | null;
  /** Sleeping customers worth calling first: highest spend, then most recently gone */
  top: SleepingCustomer[];
  birthdaysNext30Days: number;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[mid] ?? null)
    : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

/**
 * Cell dates are calendar days at UTC midnight; this is today's calendar day where the report is
 * read, in the same form. Comparing against the raw instant would be a day off around midnight.
 */
function calendarDay(now: Date): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

function birthdaySoon(birthday: Date, today: number): boolean {
  const year = new Date(today).getUTCFullYear();
  for (const y of [year, year + 1]) {
    const next = Date.UTC(y, birthday.getUTCMonth(), birthday.getUTCDate());
    const days = (next - today) / 86_400_000;
    if (days >= 0 && days <= 30) return true;
  }
  return false;
}

/** "0532 111 22 33", "5321112233" or "905321112233" → "905321112233"; null when it is no phone. */
export function whatsappNumber(digits: string): string | null {
  if (/^90[1-9]\d{9}$/.test(digits)) return digits;
  if (/^0[1-9]\d{9}$/.test(digits)) return `90${digits.slice(1)}`;
  if (/^5\d{9}$/.test(digits)) return `90${digits}`;
  // Other countries' numbers written with their code (e.g. +49 ...)
  if (/^[1-9]\d{10,14}$/.test(digits)) return digits;
  return null;
}

export function analyzeCustomers(
  rows: Cell[][],
  map: ColumnMap,
  options: { now: Date; profile: SleepProfile; averageTicketMinor?: number | null; topCount?: number },
): SleepingReport {
  const { sleepDays, lostDays } = SLEEP_PROFILES[options.profile];
  const today = calendarDay(options.now);
  const at = (row: Cell[], key: ColumnKey) => {
    const i = map[key];
    return i === null ? null : (row[i] ?? null);
  };

  let customers = 0;
  let dated = 0;
  let active = 0;
  let lost = 0;
  let birthdays = 0;
  const sleepingList: SleepingCustomer[] = [];
  const perVisit: number[] = [];
  const spends: number[] = [];
  let spendTotal = 0;
  let visitTotal = 0;

  for (const row of rows) {
    const name = String(at(row, "name") ?? "").trim();
    const phone = String(at(row, "phone") ?? "").replace(/\D/g, "");
    if (!name && phone.length < 7) continue;
    customers++;

    const spend = cellMinor(at(row, "spend"));
    const visits = cellCount(at(row, "visits"));
    if (spend !== null) {
      spends.push(spend);
      if (visits !== null) {
        spendTotal += spend;
        visitTotal += visits;
        perVisit.push(spend / visits);
      }
    }
    const birthday = parseCellDate(at(row, "birthday"));
    if (birthday && birthdaySoon(birthday, today)) birthdays++;

    const last = parseCellDate(at(row, "lastVisit"));
    if (!last || last.getTime() > today) continue;
    dated++;
    const daysAway = Math.round((today - last.getTime()) / 86_400_000);
    if (daysAway < sleepDays) active++;
    else if (daysAway >= lostDays) lost++;
    else {
      sleepingList.push({
        name: name || "–",
        phoneHint: phone.length >= 7 ? `•••• ${phone.slice(-4)}` : null,
        whatsapp: whatsappNumber(phone),
        petName: String(at(row, "petName") ?? "").trim() || null,
        daysAway,
        spendMinor: spend,
      });
    }
  }

  // Spend ÷ visits when both exist; otherwise the typical spend per customer row
  const fromList = visitTotal > 0 ? Math.round(spendTotal / visitTotal) : median(spends);
  const entered = options.averageTicketMinor ?? null;
  const averageTicketMinor = entered ?? fromList;
  const averageTicketSource = entered !== null ? "entered" : fromList !== null ? "list" : null;

  return {
    customers,
    dated,
    active,
    sleeping: sleepingList.length,
    lost,
    averageTicketMinor,
    averageTicketSource,
    sleepingValueMinor: averageTicketMinor === null ? null : sleepingList.length * averageTicketMinor,
    top: sleepingList
      .sort((a, b) => (b.spendMinor ?? 0) - (a.spendMinor ?? 0) || a.daysAway - b.daysAway)
      .slice(0, options.topCount ?? 10),
    birthdaysNext30Days: birthdays,
  };
}

/** Comma, semicolon or tab separated text, with quoted fields; Turkish Excel saves CSV with ";". */
export function parseCsv(text: string): Cell[][] {
  // Excel adds a byte order mark at the start of UTF-8 CSV files
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [";", "\t", ","].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length,
  )[0] as string;
  const rows: Cell[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/** The rhythm to judge a business by, from its sector's name ("Veteriner", "Spor salonu"...). */
export function profileForSector(sector: string | null | undefined): SleepProfile {
  const s = normalizeHeader(sector ?? "");
  if (/veteriner|pet/.test(s)) return "vet";
  if (/spor|pilates|fitness|yoga|gym/.test(s)) return "gym";
  if (/restoran|kafe|cafe|lokanta|pastane|firin|restaurant/.test(s)) return "restaurant";
  if (/dis|klinik|estetik|saglik|fizyoterapi|clinic|dental/.test(s)) return "clinic";
  if (/kuafor|berber|guzellik|tirnak|spa|salon|beauty|hair/.test(s)) return "beauty";
  return "other";
}
