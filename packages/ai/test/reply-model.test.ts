import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { AnthropicReplyModel, getReplyModel, ReplyModelError } from "../src/reply-model";

const valid = {
  reply: "Saç kesimi 350 TL.",
  intent: "price",
  confidence: 1.4,
  needsHuman: false,
  handoffReason: null,
  sourceIds: [],
  missingInfo: null,
  booking: null,
};

/** An Anthropic client whose HTTP layer returns a canned response, so no request leaves the machine. */
function fakeClient(body: unknown, status = 200): Anthropic {
  return new Anthropic({
    apiKey: "test",
    maxRetries: 0,
    fetch: async () =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  });
}

function message(text: string, stop_reason = "end_turn") {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text }],
    stop_reason,
    stop_details: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

const prompt = { system: "s", messages: [{ role: "user" as const, content: "fiyat?" }] };

describe("AnthropicReplyModel", () => {
  it("returns the validated output with confidence clamped to 0..1", async () => {
    const model = new AnthropicReplyModel(fakeClient(message(JSON.stringify(valid))), "claude-haiku-5-5");
    expect(await model.generate(prompt)).toMatchObject({ reply: "Saç kesimi 350 TL.", confidence: 1 });
  });

  it("rejects output that does not match the schema", async () => {
    const model = new AnthropicReplyModel(
      fakeClient(message(JSON.stringify({ ...valid, intent: "anything" }))),
      "claude-haiku-5-5",
    );
    await expect(model.generate(prompt)).rejects.toMatchObject({ code: "invalid_output" });
  });

  it("reports refusals", async () => {
    const model = new AnthropicReplyModel(fakeClient(message("", "refusal")), "claude-haiku-5-5");
    await expect(model.generate(prompt)).rejects.toMatchObject({ code: "refused" });
  });

  it("turns API errors into an 'unavailable' error", async () => {
    const model = new AnthropicReplyModel(
      fakeClient(
        { type: "error", error: { type: "invalid_request_error", message: "credit balance is too low" } },
        400,
      ),
      "claude-haiku-5-5",
    );
    await expect(model.generate(prompt)).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("getReplyModel", () => {
  it("fails every reply with not_configured when there is no key", async () => {
    const model = getReplyModel({});
    await expect(model.generate(prompt)).rejects.toEqual(new ReplyModelError("not_configured"));
  });

  it("uses LLM_FAST_MODEL", () => {
    expect(getReplyModel({ ANTHROPIC_API_KEY: "k", LLM_FAST_MODEL: "claude-haiku-5-5" }).model).toBe(
      "claude-haiku-5-5",
    );
  });
});
