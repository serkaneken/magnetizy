import { HashingEmbeddingProvider, type ReplyModel, type ReplyOutput } from "@ai-asistan/ai";
import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import { businessProfiles, knowledgeSources } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants } from "@ai-asistan/db/testing";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answerKnowledgeGap,
  countKnowledgeGaps,
  dismissKnowledgeGap,
  listKnowledgeGaps,
} from "../src/knowledge";
import { ensureWebchatConnection, handleWebchatMessage } from "../src/messaging";

const embedder = new HashingEmbeddingProvider();

function model(output: Partial<ReplyOutput>): ReplyModel {
  return {
    model: "fake",
    generate: vi.fn(async () => ({
      reply: "Bunu işletmeye soruyorum.",
      intent: "other" as const,
      confidence: 0.95,
      needsHuman: false,
      handoffReason: null,
      sourceIds: [],
      missingInfo: null,
      booking: null,
      ...output,
    })),
  };
}

describe("knowledge gaps: what the assistant could not answer", () => {
  let owner: TenantContext;
  let route: ChannelRoute;

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    owner = { organizationId: org.id, locationScope: "all" };
    const key = await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
        return (await ensureWebchatConnection(db, org.mainLocationId)).externalId;
      },
      appDb,
    );
    route = (await resolveChannelRoute("webchat", key, appDb))!;
  });

  afterAll(closeAll);

  const ask = (visitorId: string, message: string, output: Partial<ReplyOutput>) =>
    handleWebchatMessage(route, { visitorId, message }, { model: model(output), embedder, db: appDb });

  async function seed() {
    const missing = { needsHuman: true, handoffReason: "no data about parking" };
    await ask("visitor-gap-0000000001", "Otopark var mı?", missing);
    await ask("visitor-gap-0000000002", "otopark var mı", missing);
    await ask("visitor-gap-0000000003", "Kartla ödeme alıyor musunuz?", { confidence: 0.3 });
    // Not knowledge gaps: a complaint and a request for a person
    await ask("visitor-gap-0000000004", "Dünkü kesim berbattı", { intent: "complaint", needsHuman: true });
    await ask("visitor-gap-0000000005", "Yetkiliyle görüşmek istiyorum", {
      intent: "human_request",
      needsHuman: true,
    });
    // Moved on to an appointment offer, but the price was missing: still something to fill in
    await ask("visitor-gap-0000000007", "Ombre ne kadar?", {
      reply: "Ombre fiyatını işletme netleştirecek; isterseniz bir saat ayarlayalım mı?",
      intent: "price",
      missingInfo: "price of ombre",
    });
    // Answered fine: not a gap
    await ask("visitor-gap-0000000006", "Kaçta açılıyorsunuz?", { reply: "09:00'da açılıyoruz." });
  }

  it("lists missing answers, grouping the same question and leaving out complaints", async () => {
    await seed();
    const gaps = await withTenant(owner, (db) => listKnowledgeGaps(db), appDb);
    expect(gaps.map((g) => [g.question, g.times])).toEqual([
      ["otopark var mı", 2],
      ["Ombre ne kadar?", 1],
      ["Kartla ödeme alıyor musunuz?", 1],
    ]);
  });

  it("turns the owner's answer into knowledge and closes every copy of the question", async () => {
    await seed();
    const [parking] = await withTenant(owner, (db) => listKnowledgeGaps(db), appDb);
    const sourceId = await withTenant(
      owner,
      (db) =>
        answerKnowledgeGap(db, { id: parking!.id, answer: "Evet, binanın önünde ücretsiz otopark var." }),
      appDb,
    );
    expect(sourceId).toBeTruthy();
    const [source] = await withTenant(owner, (db) => db.select(knowledgeSources), appDb);
    expect(source).toMatchObject({ type: "text", status: "pending" });
    expect(source?.content).toBe("Soru: otopark var mı\nCevap: Evet, binanın önünde ücretsiz otopark var.");

    const left = await withTenant(owner, (db) => listKnowledgeGaps(db), appDb);
    expect(left.map((g) => g.question)).toEqual(["Ombre ne kadar?", "Kartla ödeme alıyor musunuz?"]);
    // Answering a closed gap again does nothing
    expect(
      await withTenant(owner, (db) => answerKnowledgeGap(db, { id: parking!.id, answer: "Tekrar" }), appDb),
    ).toBeNull();
  });

  it("lets the owner dismiss a question that is not for the assistant", async () => {
    await seed();
    const gaps = await withTenant(owner, (db) => listKnowledgeGaps(db), appDb);
    await withTenant(owner, (db) => dismissKnowledgeGap(db, gaps[2]!.id), appDb);
    expect(await withTenant(owner, (db) => countKnowledgeGaps(db), appDb)).toBe(2);
    expect(await withTenant(owner, (db) => db.select(knowledgeSources), appDb)).toHaveLength(0);
  });
});
