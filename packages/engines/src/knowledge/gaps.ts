import type { ScopedDb } from "@ai-asistan/db";
import { messages, type ToolCallRecord } from "@ai-asistan/db/schema";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { createTextSource } from "./service";

/**
 * Questions the assistant could not answer from the business's data: it said "I'll ask the
 * business" because the answer was missing or it was unsure, or it moved on without a fact
 * (an unlisted price: "the business will confirm, shall I book you?"). Complaints, requests for a
 * person and appointment problems are not knowledge gaps and are left out. The owner
 * answers once; the answer goes into the knowledge base and the assistant knows it next time.
 */

const GAP_REASONS = ["model_requested", "low_confidence", "unverified_price"];
const NOT_GAPS = new Set(["complaint", "human_request", "booking"]);
const MARKER = "knowledge_gap";
export const GAP_WINDOW_DAYS = 30;

export interface KnowledgeGap {
  /** The assistant message that handed over; identifies the gap. */
  id: string;
  question: string;
  askedAt: Date;
  /** How many customers asked the same thing in the window. */
  times: number;
}

export const gapAnswerSchema = z.object({
  id: z.uuid(),
  answer: z.string().trim().min(2).max(2000),
});

function normalize(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function decisionOf(m: { toolCalls: ToolCallRecord[] | null }) {
  const input = m.toolCalls?.find((c) => c.name === "reply_decision")?.input as
    { action?: string; reason?: string; missingInfo?: string | null } | undefined;
  return input ?? null;
}

const isHandled = (m: { toolCalls: ToolCallRecord[] | null }) =>
  Boolean(m.toolCalls?.some((c) => c.name === MARKER));

interface GapGroup extends KnowledgeGap {
  /** Every open handoff asking this question; one answer closes them all. */
  messageIds: string[];
}

async function openGaps(db: ScopedDb, now: Date): Promise<GapGroup[]> {
  const since = new Date(now.getTime() - GAP_WINDOW_DAYS * 86_400_000);
  const handoffs = (
    await db.select(
      messages,
      and(
        eq(messages.role, "assistant"),
        gte(messages.createdAt, since),
        // Handed over, or answered while noting what was missing (an unlisted price)
        sql`jsonb_path_exists(${messages.toolCalls}, '$[*] ? (@.name == "reply_decision" && (@.input.action == "handoff" || @.input.missingInfo.type() == "string"))')`,
      ),
    )
  ).filter((m) => {
    const decision = decisionOf(m);
    if (!decision || NOT_GAPS.has(m.intent ?? "") || isHandled(m)) return false;
    if (decision.missingInfo) return true;
    return (
      decision.action === "handoff" && decision.reason !== undefined && GAP_REASONS.includes(decision.reason)
    );
  });
  if (!handoffs.length) return [];

  // The question is the customer message stored just before the assistant's answer
  const customerMessages = await db.select(
    messages,
    and(
      inArray(messages.conversationId, [...new Set(handoffs.map((m) => m.conversationId))]),
      eq(messages.role, "customer"),
    ),
  );
  const groups = new Map<string, GapGroup>();
  for (const handoff of handoffs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    const question = customerMessages
      .filter((c) => c.conversationId === handoff.conversationId && c.createdAt <= handoff.createdAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    if (!question?.content.trim()) continue;
    const key = normalize(question.content);
    const group = groups.get(key);
    if (group) {
      group.times++;
      group.messageIds.push(handoff.id);
    } else {
      // Newest first, so the group carries the latest wording and time
      groups.set(key, {
        id: handoff.id,
        question: question.content,
        askedAt: handoff.createdAt,
        times: 1,
        messageIds: [handoff.id],
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.times - a.times || b.askedAt.getTime() - a.askedAt.getTime());
}

/** Open gaps, most asked first, then newest. */
export async function listKnowledgeGaps(
  db: ScopedDb,
  { now = new Date(), limit = 5 }: { now?: Date; limit?: number } = {},
): Promise<KnowledgeGap[]> {
  return (await openGaps(db, now))
    .slice(0, limit)
    .map(({ id, question, askedAt, times }) => ({ id, question, askedAt, times }));
}

export async function countKnowledgeGaps(db: ScopedDb, now: Date = new Date()): Promise<number> {
  return (await openGaps(db, now)).length;
}

async function markHandled(db: ScopedDb, ids: string[], input: Record<string, unknown>): Promise<void> {
  for (const id of ids) {
    const [message] = await db.select(messages, eq(messages.id, id));
    if (!message || isHandled(message)) continue;
    await db.update(
      messages,
      { toolCalls: [...(message.toolCalls ?? []), { name: MARKER, input }] },
      eq(messages.id, id),
    );
  }
}

async function findGap(db: ScopedDb, id: string, now: Date): Promise<GapGroup | null> {
  return (await openGaps(db, now)).find((g) => g.messageIds.includes(id)) ?? null;
}

/**
 * Stores the owner's answer as a knowledge source and closes the gap. Returns the new
 * source's id, to be indexed after the transaction commits; null when the gap is gone.
 */
export async function answerKnowledgeGap(
  db: ScopedDb,
  input: z.output<typeof gapAnswerSchema>,
  now: Date = new Date(),
): Promise<string | null> {
  const match = await findGap(db, input.id, now);
  if (!match) return null;
  const source = await createTextSource(db, {
    title: match.question.slice(0, 200),
    content: `Soru: ${match.question}\nCevap: ${input.answer}`,
  });
  await markHandled(db, match.messageIds, { answeredAt: now.toISOString(), sourceId: source.id });
  return source.id;
}

/** "Not a knowledge question; I'll handle these myself": hides it without teaching the assistant. */
export async function dismissKnowledgeGap(
  db: ScopedDb,
  id: string,
  now: Date = new Date(),
): Promise<boolean> {
  const match = await findGap(db, id, now);
  if (!match) return false;
  await markHandled(db, match.messageIds, { dismissedAt: now.toISOString() });
  return true;
}
