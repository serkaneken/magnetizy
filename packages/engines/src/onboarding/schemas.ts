import type { WeeklyHours } from "@ai-asistan/db/schema";
import { parsePriceRange, parsePriceToMinor } from "@ai-asistan/shared";
import { z } from "zod";

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** How the assistant talks to customers; the reply pipeline turns this into prompt instructions. */
export const TONES = ["friendly", "professional", "formal"] as const;
export type Tone = (typeof TONES)[number];

export { parsePriceToMinor };

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const dayHoursSchema = z
  .object({ closed: z.boolean(), open: time, close: time })
  // Zero-padded HH:MM compares correctly as a string; overnight hours are not supported yet
  .refine((d) => d.closed || d.open < d.close, { message: "close_before_open" });

export const workingHoursInputSchema = z.object(
  Object.fromEntries(WEEKDAYS.map((day) => [day, dayHoursSchema])) as Record<Weekday, typeof dayHoursSchema>,
);
export type WorkingHoursInput = z.infer<typeof workingHoursInputSchema>;

const DEFAULT_DAY = { closed: false, open: "09:00", close: "19:00" };

export function toWeeklyHours(input: WorkingHoursInput): WeeklyHours {
  return Object.fromEntries(
    WEEKDAYS.map((day) => {
      const d = input[day];
      return [day, d.closed ? [] : [{ open: d.open, close: d.close }]];
    }),
  ) as WeeklyHours;
}

export function fromWeeklyHours(hours: WeeklyHours): WorkingHoursInput {
  return Object.fromEntries(
    WEEKDAYS.map((day) => {
      const first = hours[day]?.[0];
      return [day, first ? { closed: false, ...first } : { ...DEFAULT_DAY, closed: true }];
    }),
  ) as WorkingHoursInput;
}

export const DEFAULT_WORKING_HOURS: WorkingHoursInput = {
  mon: DEFAULT_DAY,
  tue: DEFAULT_DAY,
  wed: DEFAULT_DAY,
  thu: DEFAULT_DAY,
  fri: DEFAULT_DAY,
  sat: DEFAULT_DAY,
  sun: { ...DEFAULT_DAY, closed: true },
};

const serviceSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    // Optional: a service without a price makes the assistant hand price questions to a human
    price: z.string().trim().max(30),
    durationMinutes: z
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .nullable(),
    /** Name of another service the assistant suggests once with this one ("" = none) */
    upsellWith: z.string().trim().max(120).optional(),
  })
  .transform((s, ctx) => {
    // "350" or a range like "350-600": the assistant quotes ranges as written
    const price = s.price === "" ? null : parsePriceRange(s.price);
    if (s.price !== "" && price === null) {
      ctx.addIssue({ code: "custom", path: ["price"], message: "invalid_price" });
      return z.NEVER;
    }
    return {
      name: s.name,
      priceMinor: price?.minMinor ?? null,
      priceMaxMinor: price?.maxMinor ?? null,
      durationMinutes: s.durationMinutes,
      upsellWith: s.upsellWith && s.upsellWith !== s.name ? s.upsellWith : null,
    };
  });

/**
 * A booking page the assistant sends customers to. We never fetch it, only share it, so the
 * check is about being a real public https address: no IPs, no localhost. People type
 * "salonum.com/randevu"; https is assumed. Empty means none.
 */
export const bookingUrlSchema = z
  .string()
  .trim()
  .max(500)
  .transform((raw, ctx) => {
    if (raw === "") return null;
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let url: URL;
    try {
      url = new URL(withScheme);
    } catch {
      ctx.addIssue({ code: "custom", message: "invalid_url" });
      return z.NEVER;
    }
    const host = url.hostname;
    const isIp = /^[\d.]+$/.test(host) || host.includes(":");
    if (url.protocol !== "https:" || !host.includes(".") || isIp || host.endsWith(".local") || url.username) {
      ctx.addIssue({ code: "custom", message: "invalid_url" });
      return z.NEVER;
    }
    return url.toString();
  });

export const businessDetailsSchema = z.object({
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(80),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s()-]{7,20}$/),
  tone: z.enum(TONES),
  workingHours: workingHoursInputSchema,
  services: z.array(serviceSchema).min(1).max(100),
  /** New customers per month the owner aims for; optional, shown as progress on the results screen. */
  monthlyGoal: z.number().int().min(1).max(100_000).nullable().optional(),
  /** Same-day reminder to customers who asked a price and did not book; on unless turned off. */
  followUpEnabled: z.boolean().optional(),
  /** The business's own booking page; empty when it has none. */
  bookingUrl: bookingUrlSchema.optional(),
});
export type BusinessDetailsInput = z.input<typeof businessDetailsSchema>;
export type BusinessDetails = z.output<typeof businessDetailsSchema>;

/** Form sections with an error, so the UI can point at what to fix without leaking zod internals. */
export function invalidSections(error: z.ZodError): string[] {
  return [...new Set(error.issues.map((i) => i.path.slice(0, 2).join(".")))];
}
