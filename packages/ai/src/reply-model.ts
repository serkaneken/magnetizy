import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

export const REPLY_INTENTS = [
  "price",
  "booking",
  "hours",
  "location",
  "service_info",
  "complaint",
  "human_request",
  "small_talk",
  "other",
] as const;

/**
 * What the model must return for every customer message. Validated twice: the API
 * constrains the output to this schema and zod parses it again on our side.
 */
export const replyOutputSchema = z.object({
  /** The message to send to the customer, in the customer's language. */
  reply: z.string(),
  intent: z.enum(REPLY_INTENTS),
  /** 0..1: how sure the model is that the reply is fully supported by the business data. */
  confidence: z.number(),
  /** True when a person at the business should take over. */
  needsHuman: z.boolean(),
  /** Short reason when needsHuman is true, e.g. "no data about parking". */
  handoffReason: z.string().nullable(),
  /** Ids of the knowledge chunks the reply relies on. */
  sourceIds: z.array(z.string()),
  /**
   * What the customer asked that the data did not contain, when the assistant still moved
   * the conversation on (e.g. "price of ombre"). Shown to the owner to fill in.
   */
  missingInfo: z.string().nullable(),
  /**
   * Filled only once the customer has given everything an appointment request needs;
   * the business confirms it. Our code validates every field again before storing it.
   */
  booking: z
    .object({
      /** [service ...] ids from the business data, add-ons included. */
      serviceIds: z.array(z.string()),
      /** Local time at the location, "YYYY-MM-DD HH:mm". */
      startsAt: z.string(),
      customerName: z.string(),
      /** Only asked on channels without a phone number (web chat). */
      phone: z.string().nullable(),
    })
    .nullable(),
});
export type ReplyOutput = z.infer<typeof replyOutputSchema>;

export interface ReplyPrompt {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
}

export type ReplyModelErrorCode = "not_configured" | "unavailable" | "refused" | "invalid_output";

export class ReplyModelError extends Error {
  constructor(
    readonly code: ReplyModelErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface ReplyModel {
  readonly model: string;
  generate(prompt: ReplyPrompt): Promise<ReplyOutput>;
}

/** Customer replies through the Anthropic API, with output constrained to replyOutputSchema. */
export class AnthropicReplyModel implements ReplyModel {
  constructor(
    private readonly client: Anthropic,
    readonly model: string,
  ) {}

  async generate(prompt: ReplyPrompt): Promise<ReplyOutput> {
    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create({
        model: this.model,
        max_tokens: 2000,
        system: prompt.system,
        messages: prompt.messages,
        // The API constrains the output to the schema; chat replies are short and latency-sensitive
        output_config: { format: zodOutputFormat(replyOutputSchema), effort: "low" },
      });
    } catch (e) {
      if (e instanceof Anthropic.APIError) {
        throw new ReplyModelError("unavailable", `${e.status}: ${e.message}`);
      }
      throw e;
    }
    if (response.stop_reason === "refusal") throw new ReplyModelError("refused");
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    // Parse again on our side: never trust model output that has not passed our own schema
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ReplyModelError("invalid_output");
    }
    const parsed = replyOutputSchema.safeParse(json);
    if (!parsed.success) throw new ReplyModelError("invalid_output");
    return { ...parsed.data, confidence: Math.min(1, Math.max(0, parsed.data.confidence)) };
  }
}

const replyEnv = z.object({
  ANTHROPIC_API_KEY: z.string().optional(),
  LLM_FAST_MODEL: z.string().min(1).default("claude-haiku-5-5"),
});

/** The model for customer chats (LLM_FAST_MODEL). Without a key every reply goes to a human. */
export function getReplyModel(env: NodeJS.ProcessEnv = process.env): ReplyModel {
  const cfg = replyEnv.parse(env);
  if (!cfg.ANTHROPIC_API_KEY) {
    return {
      model: cfg.LLM_FAST_MODEL,
      generate: async () => {
        throw new ReplyModelError("not_configured");
      },
    };
  }
  return new AnthropicReplyModel(new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY }), cfg.LLM_FAST_MODEL);
}
