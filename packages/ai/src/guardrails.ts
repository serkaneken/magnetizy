import { parsePriceToMinor } from "@ai-asistan/shared";

/**
 * Amounts written next to a currency: "350 TL", "1.250,50 ₺", "₺400", "400 lira".
 * Bare numbers are not prices (times, counts, dates), so a currency marker is required.
 */
const PRICE_PATTERNS = [/(\d[\d.,]*)\s*(?:TL|₺|lira|TRY)(?![\p{L}])/giu, /(?:₺|TRY)\s*(\d[\d.,]*)/giu];

/** Every price mentioned in a text, in minor units. */
export function findPrices(text: string): number[] {
  const found: number[] = [];
  for (const pattern of PRICE_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      // A trailing sentence period ("350 TL.") is punctuation, not a decimal separator
      const minor = parsePriceToMinor((match[1] ?? "").replace(/[.,]$/, ""));
      if (minor !== null) found.push(minor);
    }
  }
  return found;
}

/**
 * Prices must come from the catalog, never from the model: any amount in the reply that
 * is not exactly a catalog price (or a range end) blocks the reply.
 */
export function unverifiedPrices(reply: string, catalogMinor: number[]): number[] {
  const allowed = new Set(catalogMinor);
  return [...new Set(findPrices(reply))].filter((p) => !allowed.has(p));
}

/** Luhn check, so order numbers and phone numbers are not mistaken for cards. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Turkish national id checksum (11 digits, first not 0). */
function isTcKimlik(id: string): boolean {
  if (!/^[1-9]\d{10}$/.test(id)) return false;
  const d = [...id].map(Number);
  const sum = (indexes: number[]) => indexes.reduce((s, i) => s + (d[i] ?? 0), 0);
  const tenth = (((sum([0, 2, 4, 6, 8]) * 7 - sum([1, 3, 5, 7])) % 10) + 10) % 10;
  const eleventh = sum([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) % 10;
  return d[9] === tenth && d[10] === eleventh;
}

export type PiiKind = "card" | "national_id" | "iban";

/**
 * Data the assistant must never ask for or keep (card numbers, national ids, IBANs) is
 * masked before the message is stored or sent to the model.
 */
export function maskPii(text: string): { text: string; found: PiiKind[] } {
  const found = new Set<PiiKind>();
  let out = text.replace(/\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, () => {
    found.add("iban");
    return "[IBAN gizlendi]";
  });
  out = out.replace(/\b(?:\d[ -]?){13,19}\b/g, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length >= 13 && luhn(digits)) {
      found.add("card");
      return "[kart numarası gizlendi]";
    }
    return m;
  });
  out = out.replace(/\b\d{11}\b/g, (m) => {
    if (!isTcKimlik(m)) return m;
    found.add("national_id");
    return "[kimlik numarası gizlendi]";
  });
  return { text: out, found: [...found] };
}
