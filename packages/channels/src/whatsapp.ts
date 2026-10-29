import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * WhatsApp Cloud API (Meta's official API). Unofficial clients get numbers banned, so this is
 * the only WhatsApp integration. Docs: developers.facebook.com/docs/whatsapp/cloud-api
 */

/** Meta's webhook subscription check: echo the challenge only for our verify token. */
export function verifyChallenge(params: URLSearchParams, verifyToken: string | undefined): string | null {
  if (!verifyToken) return null;
  const ok = params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === verifyToken;
  return ok ? params.get("hub.challenge") : null;
}

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). Constant-time compare. */
export function verifySignature(
  rawBody: string,
  header: string | null,
  appSecret: string | undefined,
): boolean {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const received = Buffer.from(header.slice("sha256=".length), "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const webhookSchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          field: z.string(),
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }).optional(),
            contacts: z
              .array(z.object({ wa_id: z.string(), profile: z.object({ name: z.string() }).optional() }))
              .optional(),
            messages: z
              .array(
                z.object({
                  id: z.string(),
                  from: z.string(),
                  timestamp: z.string(),
                  type: z.string(),
                  text: z.object({ body: z.string() }).optional(),
                }),
              )
              .optional(),
            statuses: z
              .array(z.object({ id: z.string(), status: z.string(), recipient_id: z.string().optional() }))
              .optional(),
          }),
        }),
      ),
    }),
  ),
});

export interface InboundMessage {
  /** The business number's phone_number_id: routes the message to its organization and location. */
  phoneNumberId: string;
  /** Meta's message id (wamid); unique, used to process each message once. */
  messageId: string;
  /** The customer's WhatsApp number (wa_id), digits only. */
  from: string;
  fromName: string | null;
  /** "text" is answered; anything else (photo, voice, location) is acknowledged and handed over. */
  kind: "text" | "unsupported";
  text: string;
  sentAt: Date;
}

export interface StatusUpdate {
  phoneNumberId: string;
  messageId: string;
  status: "sent" | "delivered" | "read" | "failed";
}

/** Text messages and delivery statuses from a webhook body. Anything we don't use is ignored. */
export function parseWebhook(body: unknown): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success || parsed.data.object !== "whatsapp_business_account")
    return { messages: [], statuses: [] };
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const { metadata, contacts = [], messages: incoming = [], statuses: updates = [] } = change.value;
      for (const m of incoming) {
        if (!metadata) continue;
        messages.push({
          phoneNumberId: metadata.phone_number_id,
          messageId: m.id,
          from: m.from,
          fromName: contacts.find((c) => c.wa_id === m.from)?.profile?.name ?? null,
          kind: m.type === "text" && m.text ? "text" : "unsupported",
          text: m.text?.body ?? "",
          sentAt: new Date(Number(m.timestamp) * 1000),
        });
      }
      for (const s of updates) {
        if (!metadata) continue;
        if (s.status === "sent" || s.status === "delivered" || s.status === "read" || s.status === "failed") {
          statuses.push({ phoneNumberId: metadata.phone_number_id, messageId: s.id, status: s.status });
        }
      }
    }
  }
  return { messages, statuses };
}

/** Meta allows free-form replies only within 24 hours of the customer's last message. */
export const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function canSendFreeform(lastInboundAt: Date | null, now: Date = new Date()): boolean {
  return lastInboundAt !== null && now.getTime() - lastInboundAt.getTime() < CUSTOMER_SERVICE_WINDOW_MS;
}

export class WhatsAppSendError extends Error {
  constructor(
    readonly code: "window_closed" | "rejected" | "unavailable",
    message?: string,
  ) {
    super(message ?? code);
  }
}

const sendResponse = z.object({ messages: z.array(z.object({ id: z.string() })).min(1) });

export interface WhatsAppCredentials {
  phoneNumberId: string;
  accessToken: string;
}

/** Sends a text reply. The caller must check the 24-hour window first (see canSendFreeform). */
export async function sendWhatsAppText(
  credentials: WhatsAppCredentials,
  input: { to: string; text: string },
  {
    fetchFn = fetch,
    graphVersion = process.env.WHATSAPP_GRAPH_VERSION ?? "v23.0",
  }: { fetchFn?: typeof fetch; graphVersion?: string } = {},
): Promise<{ messageId: string }> {
  let res: Response;
  try {
    res = await fetchFn(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(credentials.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${credentials.accessToken}`, "content-type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: input.to,
          type: "text",
          text: { body: input.text },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch {
    throw new WhatsAppSendError("unavailable");
  }
  if (!res.ok)
    throw new WhatsAppSendError(res.status >= 500 ? "unavailable" : "rejected", `HTTP ${res.status}`);
  const parsed = sendResponse.safeParse(await res.json());
  const [sent] = parsed.success ? parsed.data.messages : [];
  if (!sent) throw new WhatsAppSendError("rejected", "unexpected response");
  return { messageId: sent.id };
}

const numberResponse = z.object({
  display_phone_number: z.string(),
  verified_name: z.string().optional(),
});

/**
 * Checks the credentials a business entered against Meta before we store them, and returns
 * the number as WhatsApp shows it. Wrong id or token: "rejected"; Meta unreachable: "unavailable".
 */
export async function checkWhatsAppNumber(
  credentials: WhatsAppCredentials,
  {
    fetchFn = fetch,
    graphVersion = process.env.WHATSAPP_GRAPH_VERSION ?? "v23.0",
  }: { fetchFn?: typeof fetch; graphVersion?: string } = {},
): Promise<{ displayPhone: string; verifiedName: string | null }> {
  let res: Response;
  try {
    res = await fetchFn(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(credentials.phoneNumberId)}?fields=display_phone_number,verified_name`,
      {
        headers: { authorization: `Bearer ${credentials.accessToken}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch {
    throw new WhatsAppSendError("unavailable");
  }
  if (!res.ok)
    throw new WhatsAppSendError(res.status >= 500 ? "unavailable" : "rejected", `HTTP ${res.status}`);
  const parsed = numberResponse.safeParse(await res.json());
  if (!parsed.success) throw new WhatsAppSendError("rejected", "unexpected response");
  return { displayPhone: parsed.data.display_phone_number, verifiedName: parsed.data.verified_name ?? null };
}
