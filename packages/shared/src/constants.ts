export const LOCALES = ["tr", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "tr";

/**
 * Vector size of knowledge_chunks.embedding. It is baked into the DB migration,
 * so changing it requires a new migration and re-embedding all chunks.
 * The configured EMBEDDING_DIM env var must equal this value.
 */
export const EMBEDDING_DIMENSIONS = 1024;

export const ENGINES = [
  { id: 1, slug: "messaging", nameTr: "AI Mesaj Asistanı", nameEn: "AI Messaging Assistant", phase: 1 },
  { id: 2, slug: "reviews", nameTr: "Yorum Yönetimi", nameEn: "Review Management", phase: 2 },
  { id: 3, slug: "documents", nameTr: "Doküman & Veri Okuyucu", nameEn: "Document & Data Reader", phase: 3 },
  { id: 4, slug: "content", nameTr: "İçerik & Çeviri Üretici", nameEn: "Content & Translation", phase: 3 },
  {
    id: 5,
    slug: "internal-kb",
    nameTr: "Şirket İçi Bilgi Asistanı",
    nameEn: "Internal Knowledge Assistant",
    phase: 3,
  },
  { id: 6, slug: "insights", nameTr: "Rapor & Tek Aksiyon", nameEn: "Report & One Action", phase: 2 },
  { id: 7, slug: "automation", nameTr: "Otomatik Aksiyon", nameEn: "Automated Actions", phase: 2 },
] as const;
export type EngineId = (typeof ENGINES)[number]["id"];

export const PRICE_TIERS = ["low", "medium", "high"] as const;
export type PriceTier = (typeof PRICE_TIERS)[number];

/** Turkish labels used in the product catalog spreadsheet. */
export const PRICE_TIER_FROM_TR: Record<string, PriceTier> = {
  Düşük: "low",
  Orta: "medium",
  Yüksek: "high",
};
