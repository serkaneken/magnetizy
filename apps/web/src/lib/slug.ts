const TR_MAP: Record<string, string> = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u" };

/** "Yıldız Kuaför" -> "yildiz-kuafor-x7k2" (suffix keeps slugs unique without a lookup). */
export function orgSlug(name: string, suffix = Math.random().toString(36).slice(2, 6)): string {
  const base = name
    .replace(/[çğıİöşü]/gi, (c) => TR_MAP[c] ?? TR_MAP[c.toLowerCase()] ?? c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "isletme"}-${suffix}`;
}
