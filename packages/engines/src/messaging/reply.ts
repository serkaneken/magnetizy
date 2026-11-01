import {
  maskPii,
  ReplyModelError,
  unverifiedPrices,
  type EmbeddingProvider,
  type PiiKind,
  type ReplyModel,
  type ReplyModelErrorCode,
} from "@ai-asistan/ai";
import { getDb, withTenant, type Database, type TenantContext } from "@ai-asistan/db";
import { businessProfiles } from "@ai-asistan/db/schema";
import { searchKnowledge, type KnowledgeMatch } from "../knowledge/service";
import { validateBooking, type BookingChannel, type ValidBooking } from "./booking";
import { allowedPrices, loadReplyContext } from "./context";
import { buildSystemPrompt } from "./prompt";

export type HandoffReason =
  | "model_requested"
  | "low_confidence"
  | "unverified_price"
  | "no_business_data"
  /** A photo, voice note or other non-text message: a person must look at it */
  | "unsupported_message"
  /** The customer wants an appointment but the request did not pass our checks: a person follows up */
  | "booking_unclear"
  | ReplyModelErrorCode;

export interface ReplyDecision {
  /** "reply": send the text as the assistant. "handoff": send the text and let a person take over. */
  action: "reply" | "handoff";
  text: string;
  reason: HandoffReason | null;
  /** Free-text detail from the model when it asked for a human. */
  detail: string | null;
  intent: string | null;
  confidence: number | null;
  sources: Pick<KnowledgeMatch, "chunkId" | "sourceTitle">[];
  /** The customer's message with card numbers, national ids and IBANs masked: store this one. */
  customerMessage: string;
  pii: PiiKind[];
  /** A validated appointment request to store as pending; the business confirms it. */
  booking: ValidBooking | null;
  /** Something the customer asked that the data lacked, though the reply moved on ("price of ombre"). */
  missingInfo: string | null;
  /** The reply sent the customer to the business's own booking page. */
  sentBookingLink: boolean;
}

export interface ChatTurn {
  role: "customer" | "assistant";
  content: string;
}

export interface ReplyDeps {
  model: ReplyModel;
  embedder: EmbeddingProvider;
  db?: Database;
  now?: Date;
}

const HANDOFF_TEXT = {
  tr: "Bu konuyu işletmeye soruyorum, en kısa sürede size dönüş yapılacak.",
  en: "I'm checking this with the business; someone will get back to you shortly.",
} as const;

const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;
const HISTORY_TURNS = 10;

/**
 * Motor 1's reply pipeline for one customer message:
 * mask PII -> retrieve knowledge -> read business data -> model -> guardrails -> decision.
 * Follows the tenant rule: no model or embedding call runs inside a transaction.
 */
export async function replyToCustomer(
  ctx: TenantContext,
  input: {
    locationId: string;
    message: string;
    history: ChatTurn[];
    locale?: "tr" | "en";
    channel?: BookingChannel;
  },
  { model, embedder, db: database = getDb(), now = new Date() }: ReplyDeps,
): Promise<ReplyDecision> {
  const { text: customerMessage, found: pii } = maskPii(input.message);
  const handoffText = HANDOFF_TEXT[input.locale ?? "tr"];
  const channel = input.channel ?? "webchat";
  const base = {
    customerMessage,
    pii,
    intent: null,
    confidence: null,
    detail: null,
    sources: [],
    booking: null,
    missingInfo: null,
    sentBookingLink: false,
  };
  const handoff = (reason: HandoffReason, extra: Partial<ReplyDecision> = {}): ReplyDecision => ({
    ...base,
    action: "handoff",
    text: handoffText,
    reason,
    ...extra,
  });

  const [embedding] = await embedder.embed([customerMessage], "query");

  const loaded = await withTenant(
    ctx,
    async (db, tx) => {
      const context = await loadReplyContext(db, tx, input.locationId);
      const [profile] = await db.select(businessProfiles);
      const knowledge = embedding
        ? await searchKnowledge(db, tx, {
            embedding,
            model: embedder.model,
            minScore: embedder.minRelevance,
            locationId: input.locationId,
            limit: 5,
          })
        : [];
      return { context, knowledge, threshold: profile?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD };
    },
    database,
  );
  if (!loaded.context) return handoff("no_business_data");
  const { context, knowledge, threshold } = loaded;

  let output;
  try {
    output = await model.generate({
      system: buildSystemPrompt(context, knowledge, now, channel),
      messages: [
        ...input.history.slice(-HISTORY_TURNS).map((t) => ({
          role: t.role === "customer" ? ("user" as const) : ("assistant" as const),
          content: t.content,
        })),
        { role: "user", content: customerMessage },
      ],
    });
  } catch (e) {
    if (e instanceof ReplyModelError) return handoff(e.code);
    throw e;
  }

  const usedIds = new Set(output.sourceIds);
  const sources = knowledge
    .filter((k) => usedIds.has(k.chunkId))
    .map(({ chunkId, sourceTitle }) => ({ chunkId, sourceTitle }));
  const decided = {
    intent: output.intent,
    confidence: output.confidence,
    sources,
    missingInfo: output.missingInfo?.trim().slice(0, 200) || null,
  };

  // A made-up price is the most expensive mistake: block before anything else
  if (unverifiedPrices(output.reply, allowedPrices(context)).length) {
    return handoff("unverified_price", decided);
  }
  if (output.needsHuman) {
    // The model's own wording ("I'll ask the business about parking") is kept when it passed the price check
    return handoff("model_requested", {
      ...decided,
      text: output.reply.trim() || handoffText,
      detail: output.handoffReason,
    });
  }
  if (output.confidence < threshold) return handoff("low_confidence", decided);

  // A business with its own booking page takes bookings there; requests are never collected here
  if (context.bookingUrl) {
    return {
      ...base,
      ...decided,
      action: "reply",
      text: output.reply,
      reason: null,
      sentBookingLink: output.reply.includes(context.bookingUrl),
    };
  }
  if (output.booking) {
    const checked = validateBooking(output.booking, context, { channel, now });
    // The customer was about to hear "request received": never say that about a request we cannot store
    if ("problem" in checked) return handoff("booking_unclear", { ...decided, detail: checked.problem });
    return {
      ...base,
      ...decided,
      action: "reply",
      text: output.reply,
      reason: null,
      booking: checked.booking,
    };
  }
  return { ...base, ...decided, action: "reply", text: output.reply, reason: null };
}
