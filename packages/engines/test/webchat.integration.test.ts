import { HashingEmbeddingProvider, type ReplyModel, type ReplyOutput } from "@ai-asistan/ai";
import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import { businessProfiles, catalogItems, conversations } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, resetTenants } from "@ai-asistan/db/testing";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ensureWebchatConnection,
  handleWebchatMessage,
  listVisitorMessages,
  loadPublicPage,
  webchatKeySchema,
} from "../src/messaging";

const embedder = new HashingEmbeddingProvider();

function model(output: Partial<ReplyOutput>): ReplyModel {
  return {
    model: "fake",
    generate: vi.fn(async () => ({
      reply: "",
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

describe("public web chat", () => {
  let owner: TenantContext;
  let route: ChannelRoute;
  let key: string;

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    owner = { organizationId: org.id, locationScope: "all" };
    const connection = await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
        await db.insert(catalogItems, { name: "Saç kesimi", priceMinor: 35000 });
        const first = await ensureWebchatConnection(db, org.mainLocationId);
        const again = await ensureWebchatConnection(db, org.mainLocationId);
        expect(again.id).toBe(first.id);
        return first;
      },
      appDb,
    );
    key = connection.externalId;
    route = (await resolveChannelRoute("webchat", key, appDb))!;
  });

  afterAll(closeAll);

  const deps = (m: ReplyModel) => ({ model: m, embedder, db: appDb });

  it("issues an unguessable key that routes back to the business", () => {
    expect(webchatKeySchema.safeParse(key).success).toBe(true);
    expect(route.organizationId).toBe(owner.organizationId);
  });

  it("shows the business page from structured data", async () => {
    const page = await loadPublicPage(route, appDb);
    expect(page).toMatchObject({
      businessName: "Yıldız Kuaför",
      catalog: [{ name: "Saç kesimi", priceMinor: 35000 }],
    });
  });

  it("answers a visitor and keeps the conversation per visitor", async () => {
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-one-123456", message: "Saç kesimi ne kadar?" },
      deps(model({ reply: "Saç kesimi 350 TL." })),
    );
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-two-123456", message: "Merhaba" },
      deps(model({ reply: "Merhaba!" })),
    );

    const one = await listVisitorMessages(route, "visitor-one-123456", appDb);
    expect(one.map((m) => m.content)).toEqual(["Saç kesimi ne kadar?", "Saç kesimi 350 TL."]);
    expect(await listVisitorMessages(route, "nobody-1234567890", appDb)).toEqual([]);
  });

  it("goes quiet after a handover until the business answers", async () => {
    const visitorId = "visitor-handoff-1234";
    await handleWebchatMessage(
      route,
      { visitorId, message: "Yetkiliyle görüşmek istiyorum" },
      deps(model({ reply: "Hemen işletmeye iletiyorum.", needsHuman: true })),
    );
    const silent = model({ reply: "should not be sent" });
    const chat = await handleWebchatMessage(route, { visitorId, message: "Orada mısınız?" }, deps(silent));

    expect(silent.generate).not.toHaveBeenCalled();
    expect(chat.map((m) => m.role)).toEqual(["customer", "assistant", "customer"]);
    const [conversation] = await withTenant(owner, (db) => db.select(conversations), appDb);
    expect(conversation).toMatchObject({ handledBy: "human", status: "pending_human", isTest: false });
  });
});
