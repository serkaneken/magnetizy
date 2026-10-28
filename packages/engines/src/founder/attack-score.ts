/**
 * "Attack score": which sector group the founder should sell to next. Explicit and tested
 * so the ranking can be explained; every input is computed data, never model output.
 */

/** Below this many trials a group's own numbers are noise; the prior is used instead. */
export const MIN_TRIALS_FOR_DATA = 5;

export const DEFAULT_WEIGHTS = {
  conversion: 0.4,
  speed: 0.2,
  margin: 0.2,
  retention: 0.2,
} as const;
export type AttackWeights = { [K in keyof typeof DEFAULT_WEIGHTS]: number };

export type PriceTier = "low" | "medium" | "high";

const PRICE_VALUE: Record<PriceTier, number> = { low: 0.4, medium: 0.7, high: 1 };

/** Hours to the first captured appointment/lead at which speed scores 0. */
const SLOW_FIRST_WIN_HOURS = 72;

export interface TemplateFacts {
  difficulty: number; // 1 (easy) - 5 (hard), from the spreadsheet
  priceTier: PriceTier;
}

/**
 * Prior from the spreadsheet when there is no sales data: easy-to-deliver ideas that can
 * charge more score higher. 0..1.
 */
export function priorScore(templates: TemplateFacts[]): number | null {
  if (!templates.length) return null;
  const scores = templates.map((t) => ((6 - clamp(t.difficulty, 1, 5)) / 5) * PRICE_VALUE[t.priceTier]);
  return Math.max(...scores);
}

export interface GroupMetrics {
  trials: number;
  paid: number;
  /** Median hours from trial start to the first captured appointment or lead. */
  medianHoursToFirstWin: number | null;
  /** Gross margin 0..1 (revenue minus LLM and channel costs). */
  grossMargin: number | null;
  refunded: number;
  churned30d: number;
}

function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x));
}

/** Score from the group's own numbers; null until there are enough trials. 0..1. */
export function dataScore(m: GroupMetrics, weights: AttackWeights = DEFAULT_WEIGHTS): number | null {
  if (m.trials < MIN_TRIALS_FOR_DATA) return null;
  const parts: [number, number | null][] = [
    [weights.conversion, m.paid / m.trials],
    [
      weights.speed,
      m.medianHoursToFirstWin === null
        ? null
        : 1 - clamp(m.medianHoursToFirstWin, 0, SLOW_FIRST_WIN_HOURS) / SLOW_FIRST_WIN_HOURS,
    ],
    [weights.margin, m.grossMargin === null ? null : clamp(m.grossMargin, 0, 1)],
    [weights.retention, m.paid ? 1 - clamp((m.refunded + m.churned30d) / m.paid, 0, 1) : null],
  ];
  // Unknown components (e.g. no paying customers yet) are left out, not counted as zero
  const known = parts.filter((p): p is [number, number] => p[1] !== null && p[0] > 0);
  const totalWeight = known.reduce((s, [w]) => s + w, 0);
  if (!totalWeight) return null;
  return known.reduce((s, [w, v]) => s + w * v, 0) / totalWeight;
}

export interface AttackScore {
  score: number | null;
  /** True when the score comes from the spreadsheet prior ("veri az" in the UI). */
  isPrior: boolean;
}

export function attackScore(
  metrics: GroupMetrics,
  templates: TemplateFacts[],
  weights: AttackWeights = DEFAULT_WEIGHTS,
): AttackScore {
  const fromData = dataScore(metrics, weights);
  return fromData === null
    ? { score: priorScore(templates), isPrior: true }
    : { score: fromData, isPrior: false };
}
