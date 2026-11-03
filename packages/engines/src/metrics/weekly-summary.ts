import {
  getDb,
  getSystemDb,
  withSystemAccess,
  withTenant,
  type Database,
  type ScopedDb,
} from "@ai-asistan/db";
import { appointments, messages, metricEvents, organizations, weeklySummaries } from "@ai-asistan/db/schema";
import { Queue } from "bullmq";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import { countKnowledgeGaps, listKnowledgeGaps } from "../knowledge/gaps";
import { redisConnection } from "../knowledge/queue";
import { zonedLocalToUtc } from "../messaging/booking";
import { localTime } from "../messaging/context";
import { countWaiting } from "../messaging/inbox";
import { webPushNotifier, type Notifier } from "../notifications/push";
import { WEEKDAYS } from "../onboarding/schemas";
import { computeResults, computeSales } from "./results";

/**
 * The owner's Monday summary: what the assistant did last week, in money where it can be
 * counted, and the one thing to do this week. Built from recorded events only, frozen when
 * sent, so last week's numbers never change.
 */

export const actionCodes = [
  "pending_appointments",
  "waiting",
  "gap",
  "quiet",
  "share_page",
  "keep_going",
] as const;
const count = z.number().int().nonnegative();

export const weeklySummarySchema = z.object({
  customers: count,
  answered: count,
  answeredAfterHours: count,
  appointmentsRequested: count,
  appointmentsConfirmed: count,
  confirmedValueMinor: count,
  bookingLinksSent: count,
  followUpsBooked: count,
  /** Asked a price during the week and never booked or followed a booking link */
  quiet: count,
  /** Customers who wrote the week before, for the trend */
  previousCustomers: count,
  /** The question asked most that the assistant couldn't answer, if any */
  topGap: z.object({ question: z.string(), times: count }).nullable(),
  action: z.object({ code: z.enum(actionCodes), count: count }),
});
export type WeeklySummary = z.infer<typeof weeklySummarySchema>;

const DAY = 86_400_000;
const SEND_AT = "09:00";

/** Monday 00:00 of the week `now` falls in, and of the week before, at the business's timezone. */
export function weekBounds(now: Date, timezone: string): { lastWeekStart: Date; thisWeekStart: Date } {
  const local = localTime(timezone, now);
  const [y, m, d] = local.date.split("-").map(Number) as [number, number, number];
  const daysSinceMonday = WEEKDAYS.indexOf(local.weekday);
  const monday = new Date(Date.UTC(y, m - 1, d) - daysSinceMonday * DAY);
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const thisWeekStart = zonedLocalToUtc(`${iso(monday)} 00:00`, timezone);
  const lastWeekStart = zonedLocalToUtc(`${iso(new Date(monday.getTime() - 7 * DAY))} 00:00`, timezone);
  if (!thisWeekStart || !lastWeekStart) throw new Error(`bad timezone ${timezone}`);
  return { lastWeekStart, thisWeekStart };
}

export async function buildWeeklySummary(
  db: ScopedDb,
  { from, to, now = new Date() }: { from: Date; to: Date; now?: Date },
): Promise<WeeklySummary> {
  const previousFrom = new Date(from.getTime() - 7 * DAY);
  const events = await db.select(
    metricEvents,
    and(gte(metricEvents.occurredAt, previousFrom), lt(metricEvents.occurredAt, to)),
  );
  const week = computeResults(events, from, to);
  const previous = computeResults(events, previousFrom, from);
  const sales = computeSales(events, from, to);

  // Quiet: the assistant answered a price question this week and the customer never moved on
  const priceAnswers = await db.select(
    messages,
    and(
      eq(messages.role, "assistant"),
      eq(messages.intent, "price"),
      gte(messages.createdAt, from),
      lt(messages.createdAt, to),
    ),
  );
  const asked = new Set(priceAnswers.map((m) => m.conversationId));
  const movedOn = new Set(
    events
      .filter((e) => e.type === "appointment_requested" || e.type === "booking_link_sent")
      .map((e) => e.conversationId),
  );
  if (asked.size) {
    const booked = await db.select(appointments, inArray(appointments.conversationId, [...asked]));
    for (const b of booked) movedOn.add(b.conversationId);
  }
  const quiet = [...asked].filter((id) => !movedOn.has(id)).length;

  const [gap] = await listKnowledgeGaps(db, { now, limit: 1 });
  const pending = (await db.select(appointments, eq(appointments.status, "pending"))).length;
  const waiting = await countWaiting(db);
  const gaps = await countKnowledgeGaps(db, now);

  // One thing to do this week, most valuable first
  const action: WeeklySummary["action"] =
    pending > 0
      ? { code: "pending_appointments", count: pending }
      : waiting > 0
        ? { code: "waiting", count: waiting }
        : gaps > 0
          ? { code: "gap", count: gaps }
          : quiet > 0
            ? { code: "quiet", count: quiet }
            : week.customers === 0
              ? { code: "share_page", count: 0 }
              : { code: "keep_going", count: 0 };

  return {
    customers: week.customers,
    answered: week.answered,
    answeredAfterHours: week.answeredAfterHours,
    appointmentsRequested: sales.appointmentsRequested,
    appointmentsConfirmed: sales.appointmentsConfirmed,
    confirmedValueMinor: sales.confirmedValueMinor,
    bookingLinksSent: sales.bookingLinksSent,
    followUpsBooked: sales.followUpsBooked,
    quiet,
    previousCustomers: previous.customers,
    topGap: gap ? { question: gap.question, times: gap.times } : null,
    action,
  };
}

function lira(minor: number): string {
  return `${Math.round(minor / 100).toLocaleString("tr-TR")} TL`;
}

/** The Monday notification: the week in one line, then the one thing to do. Turkish, like the other alerts. */
export function summaryNotification(s: WeeklySummary): { title: string; body: string } {
  const facts =
    s.customers === 0
      ? ["Geçen hafta kimse yazmadı"]
      : [
          s.answeredAfterHours > 0
            ? `mesai dışında ${s.answeredAfterHours} müşteri yakaladım`
            : `${s.answered} müşteriye cevap verdim`,
          s.appointmentsRequested > 0 ? `${s.appointmentsRequested} randevu talebi` : null,
          s.confirmedValueMinor > 0 ? `onaylanan ${lira(s.confirmedValueMinor)}` : null,
        ].filter((f): f is string => f !== null);
  const todo: Record<WeeklySummary["action"]["code"], string> = {
    pending_appointments: `${s.action.count} randevu talebini onayla`,
    waiting: `${s.action.count} müşteri cevabını bekliyor`,
    gap: s.topGap ? `"${s.topGap.question.slice(0, 40)}" sorusunu cevapla` : "bilemediğim soruları cevapla",
    quiet: `fiyat sorup susan ${s.action.count} kişiye yaz`,
    share_page: "sayfanı Instagram'da ve Google'da paylaş",
    keep_going: "böyle devam",
  };
  return {
    title: "📊 Geçen haftan",
    body: `${facts.join(" · ")}. Bu haftanın tek işi: ${todo[s.action.code]}.`,
  };
}

const orgRow = z.object({ id: z.uuid(), timezone: z.string(), created_at: z.coerce.date() });

/**
 * Freezes and sends last week's summary for every business whose Monday 09:00 has come
 * (in its own timezone). Each week is summarised and notified once. Returns how many were sent.
 */
export async function sendDueWeeklySummaries(
  deps: { now?: Date; db?: Database; systemDb?: Database; notify?: Notifier } = {},
): Promise<number> {
  const now = deps.now ?? new Date();
  const database = deps.db ?? getDb();
  const notify = deps.notify ?? webPushNotifier(undefined, { db: database });
  const orgs = await withSystemAccess(
    "weekly summary batch: find businesses whose Monday summary is due",
    (tx) =>
      tx
        .select({
          id: organizations.id,
          timezone: organizations.timezone,
          created_at: organizations.createdAt,
        })
        .from(organizations)
        .where(eq(organizations.isDemo, false)),
    {},
    deps.systemDb ?? getSystemDb(),
  );
  let sent = 0;
  for (const org of z.array(orgRow).parse(orgs)) {
    const local = localTime(org.timezone, now);
    if (local.weekday !== "mon" || local.time < SEND_AT) continue;
    const { lastWeekStart, thisWeekStart } = weekBounds(now, org.timezone);
    // A business that started this week has no past week to look back on yet
    if (org.created_at >= thisWeekStart) continue;
    const ctx = { organizationId: org.id, locationScope: "all" as const };
    const stored = await withTenant(
      ctx,
      async (db) => {
        const [existing] = await db.select(weeklySummaries, eq(weeklySummaries.weekStart, lastWeekStart));
        if (existing) return null;
        const summary = await buildWeeklySummary(db, { from: lastWeekStart, to: thisWeekStart, now });
        const [row] = await db.insert(weeklySummaries, {
          weekStart: lastWeekStart,
          weekEnd: thisWeekStart,
          summary,
          notifiedAt: now,
        });
        return row ? summary : null;
      },
      database,
    ).catch((e: unknown) => {
      // Two workers at once: the unique week constraint lets only one through
      if ((e as { cause?: { code?: string } }).cause?.code === "23505") return null;
      throw e;
    });
    if (!stored) continue;
    const { title, body } = summaryNotification(stored);
    await notify(ctx, {
      locationId: null,
      title,
      body,
      url: "/tr/summary",
      tag: `weekly-${lastWeekStart.toISOString()}`,
    });
    sent++;
  }
  return sent;
}

/** The latest frozen summary, and the live last seven days for a business that has none yet. */
export async function loadWeeklySummary(
  db: ScopedDb,
  now: Date = new Date(),
): Promise<{ frozen: boolean; from: Date; to: Date; summary: WeeklySummary }> {
  const rows = await db.select(weeklySummaries);
  const latest = rows.sort((a, b) => b.weekStart.getTime() - a.weekStart.getTime())[0];
  const parsed = latest ? weeklySummarySchema.safeParse(latest.summary) : null;
  if (latest && parsed?.success)
    return { frozen: true, from: latest.weekStart, to: latest.weekEnd, summary: parsed.data };
  const from = new Date(now.getTime() - 7 * DAY);
  return { frozen: false, from, to: now, summary: await buildWeeklySummary(db, { from, to: now, now }) };
}

export const WEEKLY_SUMMARY_QUEUE = "weekly-summaries";

/** Checks every 15 minutes; each business gets its summary once its own Monday 09:00 has come. */
export async function scheduleWeeklySummaries(): Promise<Queue> {
  const queue = new Queue(WEEKLY_SUMMARY_QUEUE, { connection: redisConnection() });
  await queue.upsertJobScheduler(
    "weekly-summaries-every-15-minutes",
    { every: 15 * 60 * 1000 },
    { name: "send-due", opts: { removeOnComplete: 100, removeOnFail: 100 } },
  );
  return queue;
}
