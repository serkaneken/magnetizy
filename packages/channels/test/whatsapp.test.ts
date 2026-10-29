import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  canSendFreeform,
  checkWhatsAppNumber,
  parseWebhook,
  sendWhatsAppText,
  verifyChallenge,
  verifySignature,
  WhatsAppSendError,
} from "../src";

/** Shape of a real Cloud API "messages" webhook. */
function webhook(messages: unknown[], statuses: unknown[] = []) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA_ID",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "905320000000", phone_number_id: "PNID" },
              contacts: [{ wa_id: "905551112233", profile: { name: "Ayşe" } }],
              messages,
              statuses,
            },
          },
        ],
      },
    ],
  };
}

describe("webhook verification", () => {
  it("echoes the challenge only for our verify token", () => {
    const params = (token: string) =>
      new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "123" });
    expect(verifyChallenge(params("secret"), "secret")).toBe("123");
    expect(verifyChallenge(params("wrong"), "secret")).toBeNull();
    expect(verifyChallenge(params("secret"), undefined)).toBeNull();
  });

  it("accepts only bodies signed with the app secret", () => {
    const body = JSON.stringify(webhook([]));
    const signature = `sha256=${createHmac("sha256", "app-secret").update(body).digest("hex")}`;
    expect(verifySignature(body, signature, "app-secret")).toBe(true);
    expect(verifySignature(`${body} `, signature, "app-secret")).toBe(false);
    expect(verifySignature(body, signature, "other")).toBe(false);
    expect(verifySignature(body, null, "app-secret")).toBe(false);
    expect(verifySignature(body, "sha256=00", "app-secret")).toBe(false);
  });
});

describe("parseWebhook", () => {
  it("reads text messages with the sender's name and routing id", () => {
    const { messages } = parseWebhook(
      webhook([
        {
          id: "wamid.1",
          from: "905551112233",
          timestamp: "1793160000",
          type: "text",
          text: { body: "Merhaba" },
        },
      ]),
    );
    expect(messages).toEqual([
      {
        phoneNumberId: "PNID",
        messageId: "wamid.1",
        from: "905551112233",
        fromName: "Ayşe",
        kind: "text",
        text: "Merhaba",
        sentAt: new Date(1793160000 * 1000),
      },
    ]);
  });

  it("marks photos and voice notes as unsupported instead of dropping them", () => {
    const { messages } = parseWebhook(
      webhook([{ id: "wamid.2", from: "905551112233", timestamp: "1793160000", type: "image" }]),
    );
    expect(messages[0]).toMatchObject({ kind: "unsupported", text: "" });
  });

  it("reads delivery statuses and ignores everything else", () => {
    expect(
      parseWebhook(webhook([], [{ id: "wamid.3", status: "read", recipient_id: "905551112233" }])).statuses,
    ).toEqual([{ phoneNumberId: "PNID", messageId: "wamid.3", status: "read" }]);
    expect(parseWebhook({ object: "page", entry: [] })).toEqual({ messages: [], statuses: [] });
    expect(parseWebhook("garbage")).toEqual({ messages: [], statuses: [] });
  });
});

describe("24-hour customer service window", () => {
  const now = new Date("2026-10-30T12:00:00Z");
  it("allows free-form replies only within 24 hours of the customer's last message", () => {
    expect(canSendFreeform(new Date("2026-10-29T12:30:00Z"), now)).toBe(true);
    expect(canSendFreeform(new Date("2026-10-29T11:59:00Z"), now)).toBe(false);
    expect(canSendFreeform(null, now)).toBe(false);
  });
});

describe("sendWhatsAppText", () => {
  const credentials = { phoneNumberId: "PNID", accessToken: "token" };

  it("posts a text message and returns Meta's message id", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://graph.facebook.com/v23.0/PNID/messages");
      expect((init!.headers as Record<string, string>).authorization).toBe("Bearer token");
      expect(JSON.parse(String(init!.body))).toEqual({
        messaging_product: "whatsapp",
        to: "905551112233",
        type: "text",
        text: { body: "Merhaba!" },
      });
      return new Response(JSON.stringify({ messages: [{ id: "wamid.out" }] }));
    });
    await expect(
      sendWhatsAppText(
        credentials,
        { to: "905551112233", text: "Merhaba!" },
        { fetchFn: fetchFn as typeof fetch, graphVersion: "v23.0" },
      ),
    ).resolves.toEqual({ messageId: "wamid.out" });
  });

  it("separates rejected messages from an unreachable API", async () => {
    const reject = vi.fn(async () => new Response("{}", { status: 400 }));
    await expect(
      sendWhatsAppText(credentials, { to: "1", text: "x" }, { fetchFn: reject as typeof fetch }),
    ).rejects.toEqual(new WhatsAppSendError("rejected", "HTTP 400"));
    const down = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    await expect(
      sendWhatsAppText(credentials, { to: "1", text: "x" }, { fetchFn: down as typeof fetch }),
    ).rejects.toMatchObject({
      code: "unavailable",
    });
  });
});

describe("checkWhatsAppNumber", () => {
  const credentials = { phoneNumberId: "123456", accessToken: "token" };

  it("returns the number as WhatsApp shows it", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ display_phone_number: "+90 532 111 22 33", verified_name: "Yıldız Kuaför" }),
    );
    await expect(checkWhatsAppNumber(credentials, { fetchFn, graphVersion: "v23.0" })).resolves.toEqual({
      displayPhone: "+90 532 111 22 33",
      verifiedName: "Yıldız Kuaför",
    });
    expect(fetchFn).toHaveBeenCalledWith(
      "https://graph.facebook.com/v23.0/123456?fields=display_phone_number,verified_name",
      expect.objectContaining({ headers: { authorization: "Bearer token" } }),
    );
  });

  it("rejects wrong credentials and reports an unreachable API separately", async () => {
    const denied = vi.fn(async () => new Response("{}", { status: 401 }));
    await expect(checkWhatsAppNumber(credentials, { fetchFn: denied })).rejects.toMatchObject({
      code: "rejected",
    });
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(checkWhatsAppNumber(credentials, { fetchFn: down })).rejects.toMatchObject({
      code: "unavailable",
    });
  });
});
