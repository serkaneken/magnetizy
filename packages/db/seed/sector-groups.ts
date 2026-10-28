export interface SectorGroupSeed {
  slug: string;
  nameTr: string;
  nameEn: string;
  description: string;
}

export const FALLBACK_GROUP_SLUG = "diger";

export const SECTOR_GROUPS: SectorGroupSeed[] = [
  {
    slug: "guzellik-bakim",
    nameTr: "Güzellik & Bakım",
    nameEn: "Beauty & Wellness",
    description: "Kuaför/berber, güzellik salonu, spor salonu",
  },
  {
    slug: "saglik",
    nameTr: "Sağlık",
    nameEn: "Healthcare",
    description: "Diş/estetik kliniği, özel klinik, fizyoterapi, veteriner",
  },
  {
    slug: "otomotiv",
    nameTr: "Otomotiv",
    nameEn: "Automotive",
    description: "Oto servis, oto galeri, rent a car, oto yıkama/lastikçi",
  },
  {
    slug: "yeme-icme",
    nameTr: "Yeme-İçme",
    nameEn: "Food & Beverage",
    description: "Restoran, kafe, pastane, fırın, çiçekçi",
  },
  {
    slug: "konaklama-turizm",
    nameTr: "Konaklama & Turizm",
    nameEn: "Hospitality & Tourism",
    description: "Otel, Airbnb/apart, tur, yat kiralama, turizm acentesi",
  },
  {
    slug: "emlak-insaat",
    nameTr: "Emlak & İnşaat",
    nameEn: "Real Estate & Construction",
    description: "Emlak, mülk/site yönetimi, inşaat, mimar, gayrimenkul geliştirici, mobilya",
  },
  {
    slug: "eticaret-perakende",
    nameTr: "E-ticaret & Perakende",
    nameEn: "E-commerce & Retail",
    description: "E-ticaret, pazaryeri satıcısı, butik, kozmetik markası, perakende mağaza",
  },
  {
    slug: "profesyonel-hizmet",
    nameTr: "Profesyonel Hizmetler",
    nameEn: "Professional Services",
    description: "Mali müşavir, hukuk bürosu, sigorta acentesi, gümrük müşaviri, ajanslar",
  },
  { slug: "egitim", nameTr: "Eğitim", nameEn: "Education", description: "Kreş, okul, kurs, sürücü kursu" },
  {
    slug: "etkinlik-eglence",
    nameTr: "Etkinlik & Eğlence",
    nameEn: "Events & Entertainment",
    description: "Düğün salonu, organizasyon, escape room, fotoğrafçı, fuar katılımcıları",
  },
  {
    slug: "uretim-lojistik-b2b",
    nameTr: "Üretim, Lojistik & B2B",
    nameEn: "Manufacturing, Logistics & B2B",
    description: "Fabrika, tekstil, toptancı, ihracatçı, lojistik, nakliyat, servis firmaları, SaaS",
  },
  {
    slug: FALLBACK_GROUP_SLUG,
    nameTr: "Diğer",
    nameEn: "Other",
    description: "Henüz bir gruba atanmamış sektörler",
  },
];

/**
 * Sector text (exactly as in the spreadsheet's "Sektör" column) -> group slug.
 * Unknown sectors fall back to "diger" and are reported by the importer.
 */
export const SECTOR_TO_GROUP: Record<string, string> = {
  // guzellik-bakim
  "Kuaför / berber": "guzellik-bakim",
  "Kuaför / güzellik salonu": "guzellik-bakim",
  "Spor salonu": "guzellik-bakim",
  // saglik
  "Diş / estetik kliniği": "saglik",
  "Diş kliniği": "saglik",
  "Fizyoterapi merkezi": "saglik",
  "Özel klinik": "saglik",
  Veteriner: "saglik",
  // otomotiv
  "Oto galeri": "otomotiv",
  "Oto servis": "otomotiv",
  "Oto yıkama / lastikçi": "otomotiv",
  "Rent a car": "otomotiv",
  // yeme-icme
  Restoran: "yeme-icme",
  "Kafe / fırın": "yeme-icme",
  "Kafe / restoran zinciri": "yeme-icme",
  "Pastane / kafe": "yeme-icme",
  "Çiçekçi / pastane": "yeme-icme",
  Franchise: "yeme-icme",
  "Franchise markası": "yeme-icme",
  // konaklama-turizm
  Otel: "konaklama-turizm",
  "Otel / pansiyon": "konaklama-turizm",
  "Airbnb / apart ev sahibi": "konaklama-turizm",
  "Turizm acentesi": "konaklama-turizm",
  "Yat kiralama / tekne turu": "konaklama-turizm",
  // emlak-insaat
  Emlak: "emlak-insaat",
  "Emlak / mülk yönetimi": "emlak-insaat",
  "Mülk / site yönetimi": "emlak-insaat",
  "Site / apartman yönetimi": "emlak-insaat",
  İnşaat: "emlak-insaat",
  "İnşaat / tadilat": "emlak-insaat",
  "Mimar / iç mimar": "emlak-insaat",
  "Gayrimenkul geliştirici": "emlak-insaat",
  Mobilya: "emlak-insaat",
  "Mobilya mağazası": "emlak-insaat",
  // eticaret-perakende
  "E-ticaret": "eticaret-perakende",
  "E-ticaret markası": "eticaret-perakende",
  "Abonelik kutusu / e-ticaret": "eticaret-perakende",
  "Pazaryeri satıcısı": "eticaret-perakende",
  "Butik / Instagram mağazası": "eticaret-perakende",
  "Butik / giyim": "eticaret-perakende",
  "Kozmetik markası": "eticaret-perakende",
  "Perakende mağaza": "eticaret-perakende",
  // profesyonel-hizmet
  "Mali müşavir": "profesyonel-hizmet",
  "Hukuk bürosu": "profesyonel-hizmet",
  "Sigorta acentesi": "profesyonel-hizmet",
  "Gümrük müşaviri": "profesyonel-hizmet",
  "Dijital ajans": "profesyonel-hizmet",
  "Reklam ajansı": "profesyonel-hizmet",
  "Çağrı merkezi": "profesyonel-hizmet",
  "Şirketler (İK/finans)": "profesyonel-hizmet",
  // egitim
  "Kreş / anaokulu": "egitim",
  Okul: "egitim",
  "Özel okul / kurs": "egitim",
  "Kurs / dershane": "egitim",
  "Eğitim / kurs": "egitim",
  "Sürücü kursu": "egitim",
  "Etkinlik / kurs": "egitim",
  // etkinlik-eglence
  "Düğün salonu / organizasyon": "etkinlik-eglence",
  "Etkinlik organizatörü": "etkinlik-eglence",
  "Escape room / oyun mekanı": "etkinlik-eglence",
  Fotoğrafçı: "etkinlik-eglence",
  "Fuar katılımcıları": "etkinlik-eglence",
  // uretim-lojistik-b2b
  Fabrika: "uretim-lojistik-b2b",
  "Tekstil üreticisi": "uretim-lojistik-b2b",
  Toptancı: "uretim-lojistik-b2b",
  "Toptancı / distribütör": "uretim-lojistik-b2b",
  İhracatçı: "uretim-lojistik-b2b",
  "İhracatçı üretici": "uretim-lojistik-b2b",
  Lojistik: "uretim-lojistik-b2b",
  Nakliyat: "uretim-lojistik-b2b",
  "Teknik servis": "uretim-lojistik-b2b",
  "Klima / beyaz eşya servisi": "uretim-lojistik-b2b",
  "B2B satış": "uretim-lojistik-b2b",
  "B2B üretici": "uretim-lojistik-b2b",
  "Satın alma (KOBİ)": "uretim-lojistik-b2b",
  Matbaa: "uretim-lojistik-b2b",
  "Yazılım şirketi": "uretim-lojistik-b2b",
  "SaaS / abonelik işi": "uretim-lojistik-b2b",
  "Mobil uygulama / SaaS": "uretim-lojistik-b2b",
  // Deliberately unmapped (too generic to place): "Hizmet işletmeleri", "YouTuber / podcast"
};

function normalize(sector: string): string {
  return sector.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("tr-TR");
}

const NORMALIZED = new Map(Object.entries(SECTOR_TO_GROUP).map(([k, v]) => [normalize(k), v]));

export function resolveSectorGroup(sector: string): { slug: string; matched: boolean } {
  const slug = NORMALIZED.get(normalize(sector));
  return slug ? { slug, matched: true } : { slug: FALLBACK_GROUP_SLUG, matched: false };
}
