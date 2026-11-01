import { HashingEmbeddingProvider, ReplyModelError, type ReplyModel, type ReplyOutput } from "@ai-asistan/ai";
import { withTenant, type TenantContext } from "@ai-asistan/db";
import { businessProfiles, catalogItems, locations, messages } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants } from "@ai-asistan/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTextSource, ingestKnowledgeSource } from "../src/knowledge";
import {
  getOrCreateTestConversation,
  listChatMessages,
  recordExchange,
  replyToCustomer,
  type ReplyPromptSpy,
} from "./messaging-helpers";
import { DEFAULT_WORKING_HOURS, toWeeklyHours } from "../src/onboarding";

const embedder = new HashingEmbeddingProvider();

function fakeModel(output: Partial<ReplyOutput> | Error): ReplyModel & ReplyPromptSpy {
  const prompts: { system: string; messages: { role: string; content: string }[] }[] = [];
  return {
    model: "fake",
    prompts,
    generate: vi.fn(async (prompt) => {
      prompts.push(prompt);
      if (output instanceof Error) throw output;
      return {
        reply: "",
        intent: "other",
        confidence: 0.9,
        needsHuman: false,
        handoffReason: null,
        sourceIds: [],
        missingInfo: null,
        booking: null,
        ...output,
      } as ReplyOutput;
    }),
  };
}

describe("reply pipeline", () => {
  let ctx: TenantContext;
  let locationId: string;

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    ctx = { organizationId: org.id, locationScope: "all" };
    locationId = org.mainLocationId;
    await withTenant(
      ctx,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför", tone: "friendly" });
        await db.update(
          locations,
          { address: "Bağdat Cad. 10", city: "İstanbul", workingHours: toWeeklyHours(DEFAULT_WORKING_HOURS) },
          eq(locations.id, locationId),
        );
        await db.insert(catalogItems, [
          { name: "Saç kesimi", priceMinor: 35000 },
          { name: "Fön", priceMinor: 20000 },
          { name: "Ombre", priceMinor: 120000, priceMaxMinor: 250000 },
          { name: "Keratin bakım" },
        ]);
      },
      appDb,
    );
  });

  afterAll(closeAll);

  const ask = (model: ReplyModel, message: string) =>
    replyToCustomer(ctx, { locationId, message, history: [] }, { model, embedder, db: appDb });

  it("sends a reply whose prices come from the catalog", async () => {
    const model = fakeModel({ reply: "Saç kesimi 350 TL 😊", intent: "price", confidence: 0.95 });
    const decision = await ask(model, "Saç kesimi ne kadar?");
    expect(decision).toMatchObject({ action: "reply", text: "Saç kesimi 350 TL 😊", reason: null });

    // The model saw the catalog and the hours as data
    const system = model.prompts[0]!.system;
    expect(system).toMatch(/- \[service [0-9a-f-]{36}\] Saç kesimi: 350 TL/);
    expect(system).toContain("Monday: 09:00-19:00");
    expect(system).toContain("<business_data>");
  });

  it("quotes ranges as written and keeps selling when a price is not listed", async () => {
    const model = fakeModel({
      reply: "Keratin bakımın fiyatını işletme netleştirecek. Size uygun bir gün ayarlayalım mı?",
      intent: "price",
      missingInfo: "price of keratin",
    });
    const decision = await ask(model, "Keratin bakım ne kadar?");
    // Not handed over: the customer is offered an appointment instead of waiting
    expect(decision).toMatchObject({ action: "reply", reason: null, missingInfo: "price of keratin" });

    const system = model.prompts[0]!.system;
    expect(system).toContain("Ombre: 1.200 TL - 2.500 TL");
    expect(system).toContain("Keratin bakım: price not listed");
    expect(system).toContain('never estimate or give a "starting from" price');

    // Both ends of a range are real prices; anything in between is not
    expect(await ask(fakeModel({ reply: "Ombre 1.200 TL - 2.500 TL arası." }), "Ombre?")).toMatchObject({
      action: "reply",
    });
    expect(await ask(fakeModel({ reply: "Ombre yaklaşık 1.800 TL." }), "Ombre?")).toMatchObject({
      action: "handoff",
      reason: "unverified_price",
    });
  });

  it("blocks a made-up price even when the model is confident", async () => {
    const decision = await ask(
      fakeModel({ reply: "Saç kesimi 300 TL.", confidence: 1 }),
      "Saç kesimi ne kadar?",
    );
    expect(decision).toMatchObject({ action: "handoff", reason: "unverified_price" });
    expect(decision.text).not.toContain("300");
  });

  it("hands over when the model asks for a human, keeping its wording", async () => {
    const decision = await ask(
      fakeModel({
        reply: "Otopark konusunu işletmeye soruyorum.",
        needsHuman: true,
        handoffReason: "no data",
      }),
      "Otopark var mı?",
    );
    expect(decision).toMatchObject({
      action: "handoff",
      reason: "model_requested",
      text: "Otopark konusunu işletmeye soruyorum.",
      detail: "no data",
    });
  });

  it("hands over below the business's confidence threshold", async () => {
    const decision = await ask(fakeModel({ reply: "Sanırım evet.", confidence: 0.4 }), "Pazar açık mısınız?");
    expect(decision).toMatchObject({ action: "handoff", reason: "low_confidence" });
  });

  it("hands over instead of failing when the model is unavailable", async () => {
    const decision = await ask(fakeModel(new ReplyModelError("unavailable")), "Merhaba");
    expect(decision).toMatchObject({ action: "handoff", reason: "unavailable" });
    expect(decision.text).toContain("işletmeye soruyorum");
  });

  it("masks card numbers before the model or the database sees them", async () => {
    const model = fakeModel({ reply: "Kart bilgisi paylaşmanıza gerek yok.", confidence: 0.9 });
    const decision = await ask(model, "Kartım 4111 1111 1111 1111, ödemeyi alın");
    expect(decision.pii).toEqual(["card"]);
    expect(JSON.stringify(model.prompts)).not.toContain("4111");

    await withTenant(
      ctx,
      async (db) => {
        const conversation = await getOrCreateTestConversation(db, locationId);
        await recordExchange(db, conversation.id, decision);
      },
      appDb,
    );
    const stored = await withTenant(ctx, (db) => db.select(messages), appDb);
    expect(JSON.stringify(stored)).not.toContain("4111");
  });

  it("gives the model the knowledge base and reports the sources it used", async () => {
    const source = await withTenant(
      ctx,
      (db) =>
        createTextSource(db, { title: "SSS", content: "Otoparkımız binanın arkasında ve ücretsizdir." }),
      appDb,
    );
    await ingestKnowledgeSource(ctx, source.id, { embedder, db: appDb });

    const probe = fakeModel({ reply: "x" });
    await ask(probe, "Otopark var mı?");
    const chunkId = /\[source ([0-9a-f-]{36})\]/.exec(probe.prompts[0]!.system)?.[1];
    expect(chunkId).toBeDefined();

    const decision = await ask(
      fakeModel({ reply: "Evet, binanın arkasında ücretsiz otopark var.", sourceIds: [chunkId!] }),
      "Otopark var mı?",
    );
    expect(decision.sources).toEqual([{ chunkId, sourceTitle: "SSS" }]);
  });

  it("keeps the test conversation in order and out of the real inbox", async () => {
    const decision = await ask(fakeModel({ reply: "Fön 200 TL." }), "Fön kaç para?");
    const chat = await withTenant(
      ctx,
      async (db) => {
        const conversation = await getOrCreateTestConversation(db, locationId);
        await recordExchange(db, conversation.id, decision);
        expect(conversation.isTest).toBe(true);
        return listChatMessages(db, conversation.id);
      },
      appDb,
    );
    expect(chat.map((m) => [m.role, m.content])).toEqual([
      ["customer", "Fön kaç para?"],
      ["assistant", "Fön 200 TL."],
    ]);
    expect(chat[1]?.decision).toMatchObject({ action: "reply", reason: null });
  });
});
