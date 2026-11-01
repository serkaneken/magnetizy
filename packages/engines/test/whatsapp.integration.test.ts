import { HashingEmbeddingProvider, type ReplyModel, type ReplyOutput } from "@ai-asistan/ai";
import { WhatsAppSendError, type sendWhatsAppText } from "@ai-asistan/channels";
import { withTenant, type TenantContext } from "@ai-asistan/db";
import { businessProfiles, contacts, conversations, messages, users } from "@ai-asistan/db/schema";
import { appDb, closeAll, createOrg, ownerDb, resetTenants } from "@ai-asistan/db/testing";
import { eq, inArray } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxError } from "../src/messaging";
import {
  assertWindowOpen,
  connectWhatsApp,
  DeliveryError,
  processWhatsAppWebhook,
  sendStaffReply,
  whatsappTarget,
} from "../src/messaging";

const embedder = new HashingEmbeddingProvider();
const PHONE_NUMBER_ID = "1234567890";
const TOKEN = "EAAG-test-token-0123456789";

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

function inbound(id: string, text: string, kind: "text" | "unsupported" = "text") {
  return {
    phoneNumberId: PHONE_NUMBER_ID,
    messageId: id,
    from: "905321112233",
    fromName: "Ayşe",
    kind,
    text,
    sentAt: new Date(),
  };
}

const createdUsers: string[] = [];

async function createUser(): Promise<string> {
  const [user] = await ownerDb
    .insert(users)
    .values({ name: "Ayşe", email: `wa-staff-${Date.now()}@example.com`, emailVerified: true })
    .returning();
  createdUsers.push(user!.id);
  return user!.id;
}

describe("WhatsApp channel", () => {
  let owner: TenantContext;
  let locationId: string;
  let send: ReturnType<typeof vi.fn<typeof sendWhatsAppText>>;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
  });

  beforeEach(async () => {
    await resetTenants();
    const org = await createOrg("salon");
    owner = { organizationId: org.id, locationScope: "all" };
    locationId = org.mainLocationId;
    await withTenant(
      owner,
      async (db) => {
        await db.insert(businessProfiles, { displayName: "Yıldız Kuaför" });
        await connectWhatsApp(db, locationId, { phoneNumberId: PHONE_NUMBER_ID, accessToken: TOKEN });
      },
      appDb,
    );
    send = vi.fn<typeof sendWhatsAppText>(async () => ({ messageId: "wamid.out-1" }));
  });

  afterAll(async () => {
    if (createdUsers.length) await ownerDb.delete(users).where(inArray(users.id, createdUsers));
    await closeAll();
  });

  const deps = (m: ReplyModel) => ({ model: m, embedder, db: appDb, send });
  const job = (msgs: ReturnType<typeof inbound>[], statuses: object[] = []) => ({ messages: msgs, statuses });

  it("stores the token and phone encrypted, never in plain text", async () => {
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "Merhaba")]), deps(model({ reply: "Merhaba!" })));
    const [contact] = await withTenant(owner, (db) => db.select(contacts), appDb);
    expect(contact?.phoneEncrypted).toBeTruthy();
    expect(contact?.phoneEncrypted).not.toContain("905321112233");
    expect(contact?.displayName).toBe("Ayşe");
  });

  it("answers, delivers through the business's own number and records the provider id", async () => {
    await processWhatsAppWebhook(
      job([inbound("wamid.in-1", "Bugün açık mısınız?")]),
      deps(model({ reply: "Evet, 19.00'a kadar açığız." })),
    );
    expect(send).toHaveBeenCalledWith(
      { phoneNumberId: PHONE_NUMBER_ID, accessToken: TOKEN },
      { to: "905321112233", text: "Evet, 19.00'a kadar açığız." },
    );
    const rows = await withTenant(owner, (db) => db.select(messages), appDb);
    const reply = rows.find((m) => m.role === "assistant");
    expect(reply).toMatchObject({ channel: "whatsapp", status: "sent", externalMessageId: "wamid.out-1" });

    // Receipts move forward only: a late "delivered" never overwrites "read"
    await processWhatsAppWebhook(
      job(
        [],
        [
          { phoneNumberId: PHONE_NUMBER_ID, messageId: "wamid.out-1", status: "read" },
          { phoneNumberId: PHONE_NUMBER_ID, messageId: "wamid.out-1", status: "delivered" },
        ],
      ),
      deps(model({})),
    );
    const after = await withTenant(owner, (db) => db.select(messages), appDb);
    expect(after.find((m) => m.role === "assistant")?.status).toBe("read");
  });

  it("processes a message Meta delivers twice only once", async () => {
    const m = model({ reply: "Merhaba!" });
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "Merhaba")]), deps(m));
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "Merhaba")]), deps(m));
    expect(m.generate).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps one thread per customer", async () => {
    const m = model({ reply: "Tamam." });
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "Merhaba")]), deps(m));
    await processWhatsAppWebhook(job([inbound("wamid.in-2", "Yarın müsait misiniz?")]), deps(m));
    const threads = await withTenant(owner, (db) => db.select(conversations), appDb);
    expect(threads).toHaveLength(1);
  });

  it("hands photos and voice notes to a person instead of guessing", async () => {
    const m = model({ reply: "should not be used" });
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "", "unsupported")]), deps(m));
    expect(m.generate).not.toHaveBeenCalled();
    const [thread] = await withTenant(owner, (db) => db.select(conversations), appDb);
    expect(thread).toMatchObject({ handledBy: "human", status: "pending_human" });
    expect(send).toHaveBeenCalledOnce();
  });

  it("marks a rejected reply as failed without retrying, retries when Meta is unreachable", async () => {
    send.mockRejectedValueOnce(new WhatsAppSendError("rejected", "bad number"));
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "Merhaba")]), deps(model({ reply: "Merhaba!" })));
    const rows = await withTenant(owner, (db) => db.select(messages), appDb);
    expect(rows.find((r) => r.role === "assistant")?.status).toBe("failed");

    send.mockRejectedValueOnce(new WhatsAppSendError("unavailable", "timeout"));
    await expect(
      processWhatsAppWebhook(job([inbound("wamid.in-2", "Orada mısınız?")]), deps(model({ reply: "Evet" }))),
    ).rejects.toThrow(WhatsAppSendError);
  });

  it("ignores numbers no business has connected", async () => {
    const m = model({ reply: "x" });
    await processWhatsAppWebhook(
      job([{ ...inbound("wamid.in-1", "Merhaba"), phoneNumberId: "999999999" }]),
      deps(m),
    );
    expect(m.generate).not.toHaveBeenCalled();
  });

  it("refuses free-form messages once the 24-hour window has closed", async () => {
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "Merhaba")]), deps(model({ reply: "Merhaba!" })));
    const target = await withTenant(
      owner,
      async (db) => {
        const [thread] = await db.select(conversations);
        return whatsappTarget(db, thread!.id);
      },
      appDb,
    );
    expect(target).not.toBeNull();
    expect(() => assertWindowOpen(target!)).not.toThrow();
    const later = new Date(Date.now() + 25 * 60 * 60 * 1000);
    expect(() => assertWindowOpen(target!, later)).toThrow(DeliveryError);
  });

  it("does not let a second business connect the same number", async () => {
    const other = await createOrg("dental");
    await expect(
      withTenant(
        { organizationId: other.id, locationScope: "all" },
        (db) =>
          connectWhatsApp(db, other.mainLocationId, { phoneNumberId: PHONE_NUMBER_ID, accessToken: TOKEN }),
        appDb,
      ),
    ).rejects.toThrow(DeliveryError);
  });

  it("delivers a staff reply from the inbox, and refuses it after 24 hours", async () => {
    await processWhatsAppWebhook(job([inbound("wamid.in-1", "", "unsupported")]), deps(model({})));
    const [thread] = await withTenant(owner, (db) => db.select(conversations), appDb);
    const userId = await createUser();
    send.mockResolvedValueOnce({ messageId: "wamid.staff-1" });

    await sendStaffReply(
      owner,
      { conversationId: thread!.id, userId, text: "Fotoğrafı aldım, bakıyorum." },
      deps(model({})),
    );
    expect(send).toHaveBeenLastCalledWith(expect.anything(), {
      to: "905321112233",
      text: "Fotoğrafı aldım, bakıyorum.",
    });
    const staff = (await withTenant(owner, (db) => db.select(messages), appDb)).find(
      (m) => m.role === "staff",
    );
    expect(staff).toMatchObject({ status: "sent", externalMessageId: "wamid.staff-1" });

    await withTenant(
      owner,
      (db) =>
        db.update(
          conversations,
          { lastInboundAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
          eq(conversations.id, thread!.id),
        ),
      appDb,
    );
    const sends = send.mock.calls.length;
    await expect(
      sendStaffReply(owner, { conversationId: thread!.id, userId, text: "Merhaba?" }, deps(model({}))),
    ).rejects.toMatchObject({ code: "window_closed" } satisfies Partial<InboxError>);
    expect(send).toHaveBeenCalledTimes(sends);
    const staffCount = (await withTenant(owner, (db) => db.select(messages), appDb)).filter(
      (m) => m.role === "staff",
    );
    expect(staffCount).toHaveLength(1);
  });
});
