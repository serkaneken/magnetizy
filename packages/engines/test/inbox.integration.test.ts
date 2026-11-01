import { HashingEmbeddingProvider, type ReplyModel, type ReplyOutput } from "@ai-asistan/ai";
import { resolveChannelRoute, withTenant, type ChannelRoute, type TenantContext } from "@ai-asistan/db";
import { businessProfiles, locations, memberships, metricEvents, users } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, ownerDb, resetTenants } from "@ai-asistan/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_WORKING_HOURS, toWeeklyHours } from "../src/onboarding";
import {
  closeConversation,
  countWaiting,
  ensureWebchatConnection,
  getInboxConversation,
  handBackToAssistant,
  handleWebchatMessage,
  InboxError,
  listInbox,
  listVisitorMessages,
  replyAsStaff,
} from "../src/messaging";

const embedder = new HashingEmbeddingProvider();
const model = (output: Partial<ReplyOutput>): ReplyModel => ({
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
});

describe("inbox", () => {
  let owner: TenantContext;
  let route: ChannelRoute;
  let userId: string;

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    owner = { organizationId: org.id, locationScope: "all" };
    const [user] = await ownerDb
      .insert(users)
      .values({ name: "Ayşe", email: `owner-${Date.now()}@example.com`, emailVerified: true })
      .returning();
    userId = user!.id;
    await ownerDb.insert(memberships).values({ organizationId: org.id, userId, role: "owner" });
    const key = await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
        // Open around the clock, so event timing doesn't depend on when the test runs
        const allDay = toWeeklyHours(
          Object.fromEntries(
            Object.keys(DEFAULT_WORKING_HOURS).map((d) => [
              d,
              { closed: false, open: "00:00", close: "23:59" },
            ]),
          ) as typeof DEFAULT_WORKING_HOURS,
        );
        await db.update(locations, { workingHours: allDay }, eq(locations.id, org.mainLocationId));
        return (await ensureWebchatConnection(db, org.mainLocationId)).externalId;
      },
      appDb,
    );
    route = (await resolveChannelRoute("webchat", key, appDb))!;
  });

  afterAll(async () => {
    await ownerDb.delete(users).where(eq(users.id, userId));
    await closeAll();
  });

  const tenant = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant(owner, fn, appDb);

  it("puts handed-over conversations on top and lets a person answer, take over and hand back", async () => {
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-calm-123456", message: "Merhaba" },
      { model: model({ reply: "Merhaba!" }), embedder, db: appDb },
    );
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-waiting-1234", message: "Yetkiliyle görüşmek istiyorum" },
      { model: model({ reply: "Hemen işletmeye iletiyorum.", needsHuman: true }), embedder, db: appDb },
    );

    const inbox = await tenant((db) => listInbox(db));
    expect(inbox.map((i) => i.state)).toEqual(["waiting", "assistant"]);
    expect(await tenant((db) => countWaiting(db))).toBe(1);
    const waiting = inbox[0]!;
    // The preview is the customer's question, not the assistant's holding reply
    expect(waiting.lastMessage).toBe("Yetkiliyle görüşmek istiyorum");

    // The person's answer reaches the visitor as the business, and the assistant stays silent
    await tenant((db) =>
      replyAsStaff(db, {
        conversationId: waiting.id,
        userId,
        text: "Merhaba, ben Ayşe. Nasıl yardımcı olabilirim?",
      }),
    );
    const afterReply = await tenant((db) => getInboxConversation(db, waiting.id));
    expect(afterReply?.item.state).toBe("mine");
    expect(afterReply?.messages.at(-1)).toMatchObject({
      role: "staff",
      content: "Merhaba, ben Ayşe. Nasıl yardımcı olabilirim?",
    });
    expect((await listVisitorMessages(route, "visitor-waiting-1234", appDb)).at(-1)?.role).toBe("staff");

    const silent = model({ reply: "should not answer" });
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-waiting-1234", message: "Yarın 15:00 olur mu?" },
      { model: silent, embedder, db: appDb },
    );
    expect(silent.generate).not.toHaveBeenCalled();

    // Handed back: the assistant answers again, with the person's reply in its history
    await tenant((db) => handBackToAssistant(db, waiting.id));
    const back = model({ reply: "Yarın 15:00 için işletme onaylayacak.", needsHuman: false });
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-waiting-1234", message: "Teşekkürler" },
      { model: back, embedder, db: appDb },
    );
    expect(back.generate).toHaveBeenCalledOnce();
    const history = vi.mocked(back.generate).mock.calls[0]![0].messages;
    expect(history.some((m) => m.role === "assistant" && m.content.startsWith("Merhaba, ben Ayşe"))).toBe(
      true,
    );
  });

  it("records the events the trial report is built from", async () => {
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-events-1234", message: "Fiyat?" },
      { model: model({ reply: "Hemen soruyorum.", needsHuman: true }), embedder, db: appDb },
    );
    const [conversation] = await tenant((db) => listInbox(db));
    await tenant((db) => replyAsStaff(db, { conversationId: conversation!.id, userId, text: "350 TL" }));

    const events = await tenant((db) => db.select(metricEvents));
    expect(events.map((e) => e.type).sort()).toEqual(["handed_off", "message_received", "staff_replied"]);
    expect(events.every((e) => e.isAfterHours === false)).toBe(true);
  });

  it("keeps one thread per customer: closing leaves a marker and writing again reopens it", async () => {
    const visitorId = "visitor-returns-1234";
    await handleWebchatMessage(
      route,
      { visitorId, message: "Merhaba" },
      { model: model({ reply: "Merhaba!" }), embedder, db: appDb },
    );
    const [conversation] = await tenant((db) => listInbox(db));
    await tenant((db) => closeConversation(db, conversation!.id));

    // The customer still sees the history, with where it was closed
    const seen = await listVisitorMessages(route, visitorId, appDb);
    expect(seen.map((m) => m.role)).toEqual(["customer", "assistant", "system"]);

    // Writing again reopens the same conversation; the assistant answers again
    const back = model({ reply: "Tekrar hoş geldiniz!" });
    await handleWebchatMessage(
      route,
      { visitorId, message: "Yine ben" },
      { model: back, embedder, db: appDb },
    );
    const inbox = await tenant((db) => listInbox(db));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ id: conversation!.id, state: "assistant", lastMessage: "Yine ben" });
    // The marker never reaches the model
    const history = vi.mocked(back.generate).mock.calls[0]![0].messages;
    expect(history.map((m) => m.content)).toEqual(["Merhaba", "Merhaba!", "Yine ben"]);
  });

  it("does not let anyone answer a closed conversation", async () => {
    await handleWebchatMessage(
      route,
      { visitorId: "visitor-closed-1234", message: "Merhaba" },
      { model: model({ reply: "Merhaba!" }), embedder, db: appDb },
    );
    const [conversation] = await tenant((db) => listInbox(db));
    await tenant((db) => closeConversation(db, conversation!.id));
    await expect(
      tenant((db) => replyAsStaff(db, { conversationId: conversation!.id, userId, text: "Selam" })),
    ).rejects.toEqual(new InboxError("closed"));
  });
});
