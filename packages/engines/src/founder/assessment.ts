import { findPrices } from "@ai-asistan/ai";
import { z } from "zod";
import { htmlToText } from "../knowledge/extract";
import { auditGoogleProfile, type GoogleProfile } from "../growth/google-profile";
import { FetchPageError, fetchPublicPage, type FetchedPage } from "../knowledge/safe-fetch";

/**
 * Pre-visit assessment: what a prospect is missing, found from public data and the founder's
 * own mystery shopper test, turned into a talk track. Rule-based on purpose: every claim on
 * the card can be traced to evidence the founder can show.
 */

// ---------- Website scan ----------

export const websiteScanSchema = z.object({
  url: z.string(),
  scannedAt: z.string(),
  ok: z.boolean(),
  error: z.string().nullable(),
  signals: z.object({
    https: z.boolean(),
    mobileFriendly: z.boolean(),
    whatsapp: z.boolean(),
    chatWidget: z.boolean(),
    onlineBooking: z.boolean(),
    prices: z.boolean(),
    openingHours: z.boolean(),
    phoneLink: z.boolean(),
    instagram: z.boolean(),
  }),
});
export type WebsiteScan = z.infer<typeof websiteScanSchema>;

const CHAT_WIDGETS = [
  "tawk.to",
  "crisp.chat",
  "intercom",
  "tidio",
  "livechatinc",
  "zendesk",
  "zopim",
  "jivosite",
  "smartsupp",
  "customerchat",
  "drift.com",
  "hubspot",
  "widget.js",
];
const BOOKING = [
  "randevu al",
  "online randevu",
  "randevu oluştur",
  "rezervasyon yap",
  "book now",
  "book online",
  "fresha.com",
  "booksy.com",
  "calendly.com",
  "setmore",
  "simplybook",
  "planla.app",
];

/** Signals from the page itself; no external lookups. */
export function analyzeWebsite(page: FetchedPage, now: Date = new Date()): WebsiteScan {
  const html = page.body.toLowerCase();
  const text = page.contentType === "html" ? htmlToText(page.body).text : page.body;
  const lowerText = text.toLowerCase();
  return {
    url: page.url,
    scannedAt: now.toISOString(),
    ok: true,
    error: null,
    signals: {
      https: page.url.startsWith("https://"),
      mobileFriendly: /<meta[^>]+name=["']viewport["']/.test(html),
      whatsapp: /wa\.me\/|api\.whatsapp\.com|whatsapp:\/\/|web\.whatsapp\.com/.test(html),
      chatWidget: CHAT_WIDGETS.some((w) => html.includes(w)),
      onlineBooking: BOOKING.some((b) => html.includes(b) || lowerText.includes(b)),
      prices: findPrices(text).length > 0,
      // "09:00 - 19:00" style ranges next to day names
      openingHours:
        /\b([01]?\d|2[0-3])[:.][0-5]\d\s*[-–]\s*([01]?\d|2[0-3])[:.][0-5]\d\b/.test(text) &&
        /(pazartesi|salı|cumartesi|pazar|hafta içi|monday|saturday|weekdays)/.test(lowerText),
      phoneLink: /href=["']tel:/.test(html),
      instagram: html.includes("instagram.com/"),
    },
  };
}

export async function scanWebsite(
  url: string,
  fetchPage: (url: string) => Promise<FetchedPage> = fetchPublicPage,
  now: Date = new Date(),
): Promise<WebsiteScan> {
  const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  try {
    return analyzeWebsite(await fetchPage(normalized), now);
  } catch (e) {
    const code = e instanceof FetchPageError ? e.code : "fetch_failed";
    return {
      url: normalized,
      scannedAt: now.toISOString(),
      ok: false,
      error: code,
      signals: {
        https: false,
        mobileFriendly: false,
        whatsapp: false,
        chatWidget: false,
        onlineBooking: false,
        prices: false,
        openingHours: false,
        phoneLink: false,
        instagram: false,
      },
    };
  }
}

// ---------- Mystery shopper test ----------

export const MYSTERY_CHANNELS = ["whatsapp", "instagram", "phone", "website"] as const;

export const mysteryTestSchema = z
  .object({
    channel: z.enum(MYSTERY_CHANNELS),
    sentAt: z.iso.datetime({ local: true, offset: true }),
    // null = no reply (yet)
    repliedAt: z.iso.datetime({ local: true, offset: true }).nullable(),
    question: z.string().trim().max(300).optional(),
  })
  .refine((m) => m.repliedAt === null || new Date(m.repliedAt) >= new Date(m.sentAt), {
    message: "reply_before_send",
    path: ["repliedAt"],
  });
export type MysteryTest = z.infer<typeof mysteryTestSchema>;

/** Minutes until the reply, or null when no reply came. */
export function replyMinutes(test: MysteryTest): number | null {
  if (!test.repliedAt) return null;
  return Math.round((new Date(test.repliedAt).getTime() - new Date(test.sentAt).getTime()) / 60_000);
}

/** After-hours messages are where a missing assistant costs the most. */
export function sentAfterHours(test: MysteryTest): boolean {
  const hour = Number(test.sentAt.slice(11, 13));
  return hour >= 20 || hour < 8;
}

// ---------- Gaps and talk track ----------

export type GapCode =
  | "mystery_no_reply"
  | "google_behind_rating"
  | "google_behind_reviews"
  | "google_low_rating"
  | "google_few_reviews"
  | "google_no_hours"
  | "mystery_slow_reply"
  | "no_website"
  | "website_unreachable"
  | "no_instant_channel"
  | "no_online_booking"
  | "no_prices"
  | "no_hours"
  | "not_mobile_friendly"
  | "no_https";

export interface Gap {
  code: GapCode;
  /** 3 = lose customers today, 2 = friction, 1 = polish */
  severity: 1 | 2 | 3;
  params: Record<string, string | number>;
}

export type OpeningCode =
  "mystery_no_reply" | "mystery_slow_reply" | "google_behind" | "no_website" | "no_instant_channel" | "pain";

export type ObjectionCode =
  | "we_have_booking"
  | "we_have_system"
  | "too_expensive"
  | "we_already_reply"
  | "google_profile"
  | "ai_mistakes"
  | "no_time"
  | "data_privacy";

export interface Pitch {
  gaps: Gap[];
  opening: { code: OpeningCode; params: Record<string, string | number> };
  /** The carrot: what the owner will see in week one, from the product catalog. */
  carrot: { trialWin: string; kpi: string };
  painPoint: string;
  /** What the assistant does about it, in the catalog's words. */
  solution: string;
  questions: GapCode[];
  objections: ObjectionCode[];
  /** Whether the hosted business page is the headline offer (no website). */
  offerHostedPage: boolean;
}

const SLOW_REPLY_MINUTES = 30;

function formatDuration(minutes: number): { value: number; unit: "minutes" | "hours" | "days" } {
  if (minutes < 120) return { value: minutes, unit: "minutes" };
  if (minutes < 48 * 60) return { value: Math.round(minutes / 60), unit: "hours" };
  return { value: Math.round(minutes / 1440), unit: "days" };
}

export function findGaps(input: {
  website: string | null;
  scan: WebsiteScan | null;
  mystery: MysteryTest | null;
  google?: GoogleProfile | null;
}): Gap[] {
  const gaps: Gap[] = [];
  const { mystery, scan } = input;

  if (mystery) {
    const minutes = replyMinutes(mystery);
    const afterHours = sentAfterHours(mystery) ? 1 : 0;
    const sentAt = mystery.sentAt.slice(11, 16);
    if (minutes === null) {
      gaps.push({
        code: "mystery_no_reply",
        severity: 3,
        params: { channel: mystery.channel, sentAt, afterHours },
      });
    } else if (minutes > SLOW_REPLY_MINUTES) {
      const d = formatDuration(minutes);
      gaps.push({
        code: "mystery_slow_reply",
        severity: 3,
        params: { channel: mystery.channel, sentAt, afterHours, value: d.value, unit: d.unit },
      });
    }
  }

  // Google Maps is where most walk-in customers find a business: how it compares nearby
  if (input.google) {
    const GOOGLE_GAPS: Partial<Record<string, GapCode>> = {
      behind_competitors_rating: "google_behind_rating",
      behind_competitors_reviews: "google_behind_reviews",
      low_rating: "google_low_rating",
      few_reviews: "google_few_reviews",
      no_hours: "google_no_hours",
    };
    for (const finding of auditGoogleProfile(input.google).findings) {
      const code = GOOGLE_GAPS[finding.code];
      if (code) gaps.push({ code, severity: finding.severity, params: finding.params });
    }
  }

  if (!input.website) {
    gaps.push({ code: "no_website", severity: 3, params: {} });
  } else if (scan && !scan.ok) {
    gaps.push({ code: "website_unreachable", severity: 2, params: { error: scan.error ?? "fetch_failed" } });
  } else if (scan) {
    const s = scan.signals;
    if (!s.whatsapp && !s.chatWidget) gaps.push({ code: "no_instant_channel", severity: 3, params: {} });
    if (!s.onlineBooking) gaps.push({ code: "no_online_booking", severity: 2, params: {} });
    if (!s.prices) gaps.push({ code: "no_prices", severity: 2, params: {} });
    if (!s.openingHours) gaps.push({ code: "no_hours", severity: 1, params: {} });
    if (!s.mobileFriendly) gaps.push({ code: "not_mobile_friendly", severity: 1, params: {} });
    if (!s.https) gaps.push({ code: "no_https", severity: 1, params: {} });
  }

  return gaps.sort((a, b) => b.severity - a.severity);
}

function chooseOpening(gaps: Gap[], google: GoogleProfile | null): Pitch["opening"] {
  const mystery = gaps.find((g) => g.code === "mystery_no_reply" || g.code === "mystery_slow_reply");
  if (mystery) return { code: mystery.code as OpeningCode, params: mystery.params };

  const behind = gaps.some((g) => g.code === "google_behind_rating" || g.code === "google_behind_reviews");
  if (behind && google) {
    const average = auditGoogleProfile(google).competitorAverage;
    return {
      code: "google_behind",
      params: {
        rating: google.rating ?? 0,
        reviews: google.reviewCount ?? 0,
        averageRating: average?.rating ?? 0,
        averageReviews: average?.reviewCount ?? 0,
        competitors: google.competitors.length,
      },
    };
  }

  const fallback = gaps.find((g) => g.code === "no_website" || g.code === "no_instant_channel");
  return fallback
    ? { code: fallback.code as OpeningCode, params: fallback.params }
    : { code: "pain", params: {} };
}

/** Opens with the strongest evidence: their own unanswered message beats any statistic. */
export function buildPitch(input: {
  template: { painPoint: string; aiAction: string; trialWin: string; kpi: string };
  website: string | null;
  scan: WebsiteScan | null;
  mystery: MysteryTest | null;
  google?: GoogleProfile | null;
}): Pitch {
  const gaps = findGaps(input);
  // Strongest evidence first: their own unanswered message, then Google next to competitors
  const opening = chooseOpening(gaps, input.google ?? null);

  return {
    gaps,
    opening,
    carrot: { trialWin: input.template.trialWin, kpi: input.template.kpi },
    painPoint: input.template.painPoint,
    solution: input.template.aiAction,
    // Ask about the gaps they will feel most; questions make the owner say the problem out loud
    questions: gaps
      .filter((g) => g.severity >= 2)
      .slice(0, 3)
      .map((g) => g.code),
    objections: [
      // A business with its own booking system hears this first: we are its front door, not a rival
      ...(input.scan?.signals.onlineBooking ? (["we_have_booking"] as const) : []),
      // Established businesses with their own software and SMS reminders
      "we_have_system",
      "too_expensive",
      "we_already_reply",
      "google_profile",
      "ai_mistakes",
      "no_time",
      "data_privacy",
    ],
    offerHostedPage: !input.website || gaps.some((g) => g.code === "website_unreachable"),
  };
}
