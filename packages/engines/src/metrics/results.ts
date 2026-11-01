import type { MetricEvent } from "./events";

/**
 * What the assistant did for a business in a period, computed only from recorded events.
 * Every number here must be explainable to the owner; nothing is estimated except the
 * clearly labelled "potential value", whose formula is shown next to it.
 */

export interface EventRow {
  type: string;
  occurredAt: Date;
  conversationId: string | null;
  locationId: string | null;
  isAfterHours: boolean | null;
  valueMinor?: number | null;
  properties?: Record<string, unknown>;
}

/** What the assistant brought in, by when it happened in the period. */
export interface SalesResults {
  /** Appointment requests the assistant collected. */
  appointmentsRequested: number;
  /** Of those, collected while the business was closed. */
  appointmentsRequestedAfterHours: number;
  appointmentsConfirmed: number;
  /** Sum of listed prices of confirmed appointments: real, not a guess. */
  confirmedValueMinor: number;
  /** Requests where the customer also took the suggested add-on. */
  addOnsAccepted: number;
  followUpsSent: number;
  /** Follow-ups that the customer answered with an appointment request. */
  followUpsBooked: number;
  /** Customers sent to the business's own booking page, counted once per conversation. */
  bookingLinksSent: number;
}

export interface Results {
  /** Conversations a customer started in the period. */
  customers: number;
  /** Of those, how many got an answer (from the assistant or a person). */
  answered: number;
  /** Started outside opening hours and answered: the ones that would have waited until morning. */
  answeredAfterHours: number;
  answeredByAssistant: number;
  handedOff: number;
  /** Handed over and still without a person's reply: customers at risk. */
  waitingForBusiness: number;
  /** Median minutes from handover to the first reply by a person; null without data. */
  medianStaffReplyMinutes: number | null;
  sales: SalesResults;
}

interface ConversationFacts {
  firstMessageAt: Date | null;
  firstAfterHours: boolean;
  aiReplied: boolean;
  handedOffAt: Date | null;
  staffRepliedAt: Date | null;
  locationId: string | null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 ? upper : ((sorted[mid - 1] ?? upper) + upper) / 2;
}

function byConversation(events: EventRow[]): Map<string, ConversationFacts> {
  const facts = new Map<string, ConversationFacts>();
  const ordered = [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  for (const e of ordered) {
    if (!e.conversationId) continue;
    const f = facts.get(e.conversationId) ?? {
      firstMessageAt: null,
      firstAfterHours: false,
      aiReplied: false,
      handedOffAt: null,
      staffRepliedAt: null,
      locationId: e.locationId,
    };
    const type = e.type as MetricEvent;
    if (type === "message_received" && !f.firstMessageAt) {
      f.firstMessageAt = e.occurredAt;
      f.firstAfterHours = e.isAfterHours === true;
    } else if (type === "ai_replied") {
      f.aiReplied = true;
    } else if (type === "handed_off" && !f.handedOffAt) {
      f.handedOffAt = e.occurredAt;
    } else if (type === "staff_replied" && !f.staffRepliedAt) {
      f.staffRepliedAt = e.occurredAt;
    }
    facts.set(e.conversationId, f);
  }
  return facts;
}

export function computeSales(events: EventRow[], from: Date, to: Date): SalesResults {
  const inPeriod = events.filter((e) => e.occurredAt >= from && e.occurredAt < to);
  const of = (type: MetricEvent) => inPeriod.filter((e) => e.type === type);
  const requested = of("appointment_requested");
  const confirmed = of("appointment_confirmed");
  const followUps = of("follow_up_sent");
  const followUpAt = new Map(followUps.map((e) => [e.conversationId, e.occurredAt]));
  return {
    appointmentsRequested: requested.length,
    appointmentsRequestedAfterHours: requested.filter((e) => e.isAfterHours === true).length,
    appointmentsConfirmed: confirmed.length,
    confirmedValueMinor: confirmed.reduce((sum, e) => sum + (e.valueMinor ?? 0), 0),
    addOnsAccepted: requested.filter((e) => e.properties?.withAddOn === true).length,
    followUpsSent: followUps.length,
    followUpsBooked: requested.filter((e) => {
      const at = followUpAt.get(e.conversationId);
      return at !== undefined && e.occurredAt > at;
    }).length,
    bookingLinksSent: new Set(of("booking_link_sent").map((e) => e.conversationId)).size,
  };
}

/** Results for conversations whose first customer message falls in [from, to). */
export function computeResults(events: EventRow[], from: Date, to: Date): Results {
  const conversations = [...byConversation(events).values()].filter(
    (f) => f.firstMessageAt && f.firstMessageAt >= from && f.firstMessageAt < to,
  );
  const answered = conversations.filter((f) => f.aiReplied || f.staffRepliedAt);
  const handedOff = conversations.filter((f) => f.handedOffAt);
  return {
    customers: conversations.length,
    answered: answered.length,
    answeredAfterHours: answered.filter((f) => f.firstAfterHours).length,
    answeredByAssistant: conversations.filter((f) => f.aiReplied).length,
    handedOff: handedOff.length,
    waitingForBusiness: handedOff.filter((f) => !f.staffRepliedAt).length,
    medianStaffReplyMinutes: median(
      handedOff.flatMap((f) =>
        f.staffRepliedAt && f.handedOffAt
          ? [Math.round((f.staffRepliedAt.getTime() - f.handedOffAt.getTime()) / 60_000)]
          : [],
      ),
    ),
    sales: computeSales(events, from, to),
  };
}

/** Per-location results, for the chain summary. */
export function computeByLocation(events: EventRow[], from: Date, to: Date): Map<string, Results> {
  const locationIds = new Set(events.map((e) => e.locationId).filter((id): id is string => Boolean(id)));
  return new Map(
    [...locationIds].map((id) => [
      id,
      computeResults(
        events.filter((e) => e.locationId === id),
        from,
        to,
      ),
    ]),
  );
}

/**
 * The chain summary's first line: best location (most customers answered) and the one
 * losing the most (handed over, still unanswered by a person). Null below two locations.
 */
export function chainSummary(
  byLocation: Map<string, Results>,
): { best: string; mostMissed: string | null } | null {
  if (byLocation.size < 2) return null;
  const entries = [...byLocation.entries()];
  const [best] = entries.sort((a, b) => b[1].answered - a[1].answered);
  if (!best) return null;
  const missed = entries
    .filter(([, r]) => r.waitingForBusiness > 0)
    .sort((a, b) => b[1].waitingForBusiness - a[1].waitingForBusiness)[0];
  return { best: best[0], mostMissed: missed?.[0] ?? null };
}

/**
 * Potential value of after-hours customers if they book: count × average listed price.
 * Labelled as potential on screen, with the formula; null when no prices are listed.
 */
export function potentialValueMinor(answeredAfterHours: number, catalogPricesMinor: number[]): number | null {
  if (!catalogPricesMinor.length) return null;
  const average = catalogPricesMinor.reduce((s, p) => s + p, 0) / catalogPricesMinor.length;
  return Math.round(answeredAfterHours * average);
}
