const MAX_PRICE_MINOR = 100_000_000 * 100;

/**
 * Parses a price typed by a Turkish or English speaker into minor units.
 * "1.250,50" and "1250.50" are both 125050; "1.250" is a thousands separator (125000).
 * Returns null when the text is not a price.
 */
export function parsePriceToMinor(raw: string): number | null {
  const s = raw.replace(/\s|₺|tl|try/gi, "");
  let normalized: string;
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) {
    normalized = s.replaceAll(".", "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normalized = s.replaceAll(".", "");
  } else if (/^\d+(\.\d{1,2})?$/.test(s)) {
    normalized = s;
  } else {
    return null;
  }
  const minor = Math.round(Number(normalized) * 100);
  return minor <= MAX_PRICE_MINOR ? minor : null;
}

/**
 * A price or a range as owners write it: "350", "350-600", "350 – 600 TL".
 * The upper bound is null for a single price; null overall when the text is not a price
 * or the range runs backwards.
 */
export function parsePriceRange(raw: string): { minMinor: number; maxMinor: number | null } | null {
  const parts = raw.split(/\s*[-–—]\s*/);
  if (parts.length === 1) {
    const single = parsePriceToMinor(raw);
    return single === null ? null : { minMinor: single, maxMinor: null };
  }
  if (parts.length !== 2) return null;
  const [low, high] = parts.map((p) => parsePriceToMinor(p ?? ""));
  if (low == null || high == null || high <= low) return null;
  return { minMinor: low, maxMinor: high };
}
