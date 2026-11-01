import type { ScopedDb } from "@ai-asistan/db";
import { catalogItems, locations, metricEvents, trialReports } from "@ai-asistan/db/schema";
import { isNull } from "drizzle-orm";
import { z } from "zod";
import {
  chainSummary,
  computeByLocation,
  computeResults,
  potentialValueMinor,
  type Results,
} from "./results";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Trial checkpoints: a progress report on day 3, the before/after report with the payment ask on day 7. */
export const TRIAL_CHECKPOINTS = [
  { kind: "day3", days: 3 },
  { kind: "day7", days: 7 },
] as const;
export type TrialReportKind = (typeof TRIAL_CHECKPOINTS)[number]["kind"];

const count = z.number().int().nonnegative();

/** Stored with each frozen report; re-validated on read like every jsonb column. */
export const reportMetricsSchema = z.object({
  customers: count,
  answered: count,
  answeredAfterHours: count,
  answeredByAssistant: count,
  handedOff: count,
  waitingForBusiness: count,
  medianStaffReplyMinutes: z.number().nullable(),
  potentialValueMinor: z.number().int().nullable(),
  /** Chain summary line, only for businesses with two or more locations. */
  bestLocation: z.string().nullable(),
  mostMissedLocation: z.string().nullable(),
  /** Added later: reports frozen before sales were measured read as zero, not as missing. */
  sales: z
    .object({
      appointmentsRequested: count,
      appointmentsRequestedAfterHours: count,
      appointmentsConfirmed: count,
      confirmedValueMinor: count,
      addOnsAccepted: count,
      followUpsSent: count,
      followUpsBooked: count,
      bookingLinksSent: count.default(0),
    })
    .default({
      appointmentsRequested: 0,
      appointmentsRequestedAfterHours: 0,
      appointmentsConfirmed: 0,
      confirmedValueMinor: 0,
      addOnsAccepted: 0,
      followUpsSent: 0,
      followUpsBooked: 0,
      bookingLinksSent: 0,
    }),
});
export type ReportMetrics = z.infer<typeof reportMetricsSchema> & Results;

export interface StoredReport {
  kind: TrialReportKind;
  periodStart: Date;
  periodEnd: Date;
  metrics: ReportMetrics;
}

export interface BusinessResults {
  last7Days: ReportMetrics;
  last30Days: ReportMetrics;
  /** Trial reports frozen at their checkpoint; numbers never change afterwards. */
  reports: StoredReport[];
}

async function inputs(db: ScopedDb) {
  const events = await db.select(metricEvents);
  const prices = (await db.select(catalogItems))
    .filter((c) => c.isActive && c.priceMinor !== null)
    .map((c) => c.priceMinor as number);
  const names = new Map((await db.select(locations)).map((l) => [l.id, l.name]));
  return { events, prices, names };
}

function metricsFor(data: Awaited<ReturnType<typeof inputs>>, from: Date, to: Date): ReportMetrics {
  const results = computeResults(data.events, from, to);
  const chain = chainSummary(computeByLocation(data.events, from, to));
  return {
    ...results,
    potentialValueMinor: potentialValueMinor(results.answeredAfterHours, data.prices),
    bestLocation: chain ? (data.names.get(chain.best) ?? null) : null,
    mostMissedLocation: chain?.mostMissed ? (data.names.get(chain.mostMissed) ?? null) : null,
  };
}

/**
 * Results for the owner's screen. Also freezes any trial report whose checkpoint has passed,
 * so day 3 and day 7 always show what was true on that day.
 */
export async function loadBusinessResults(
  db: ScopedDb,
  input: {
    now: Date;
    trialStartedAt: Date;
    /**
     * Freeze due trial reports. Only for members who see every location: RLS hides other
     * locations' events from location staff, and an organization-wide report frozen from
     * their view would keep one location's numbers forever.
     */
    freezeReports: boolean;
  },
): Promise<BusinessResults> {
  const data = await inputs(db);
  const { now, trialStartedAt } = input;

  const existing = await db.select(trialReports, isNull(trialReports.locationId));
  for (const checkpoint of TRIAL_CHECKPOINTS) {
    const periodEnd = new Date(trialStartedAt.getTime() + checkpoint.days * DAY_MS);
    if (!input.freezeReports || now < periodEnd || existing.some((r) => r.kind === checkpoint.kind)) continue;
    const [row] = await db.insert(trialReports, {
      kind: checkpoint.kind,
      locationId: null,
      periodStart: trialStartedAt,
      periodEnd,
      metrics: { ...metricsFor(data, trialStartedAt, periodEnd) },
    });
    if (row) existing.push(row);
  }

  return {
    last7Days: metricsFor(data, new Date(now.getTime() - 7 * DAY_MS), now),
    last30Days: metricsFor(data, new Date(now.getTime() - 30 * DAY_MS), now),
    reports: existing
      .sort((a, b) => a.periodEnd.getTime() - b.periodEnd.getTime())
      .flatMap((r) => {
        const metrics = reportMetricsSchema.safeParse(r.metrics);
        if ((r.kind !== "day3" && r.kind !== "day7") || !metrics.success) return [];
        return [{ kind: r.kind, periodStart: r.periodStart, periodEnd: r.periodEnd, metrics: metrics.data }];
      }),
  };
}
