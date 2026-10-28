import type { WeeklyHours } from "@ai-asistan/db/schema";
import { z } from "zod";

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** How the assistant talks to customers; the reply pipeline turns this into prompt instructions. */
export const TONES = ["friendly", "professional", "formal"] as const;
export type Tone = (typeof TONES)[number];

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
    price: z.string().trim().max(20),
    durationMinutes: z
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .nullable(),
  })
  .transform((s, ctx) => {
    const priceMinor = s.price === "" ? null : parsePriceToMinor(s.price);
    if (s.price !== "" && priceMinor === null) {
      ctx.addIssue({ code: "custom", path: ["price"], message: "invalid_price" });
      return z.NEVER;
    }
    return { name: s.name, priceMinor, durationMinutes: s.durationMinutes };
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
});
export type BusinessDetailsInput = z.input<typeof businessDetailsSchema>;
export type BusinessDetails = z.output<typeof businessDetailsSchema>;

/** Form sections with an error, so the UI can point at what to fix without leaking zod internals. */
export function invalidSections(error: z.ZodError): string[] {
  return [...new Set(error.issues.map((i) => i.path.slice(0, 2).join(".")))];
}
