import { parseWebhook, verifyChallenge, verifySignature } from "@ai-asistan/channels";
import { enqueueWhatsAppWebhook } from "@ai-asistan/engines/messaging";

/**
 * Meta's WhatsApp Cloud API webhook. GET is the one-time subscription check; POST carries
 * messages and delivery receipts, signed with the app secret. We verify, enqueue and answer
 * 200 at once: the worker does the slow part, and Meta retries webhooks that respond late.
 */

export function GET(request: Request) {
  const challenge = verifyChallenge(new URL(request.url).searchParams, process.env.META_WEBHOOK_VERIFY_TOKEN);
  return challenge === null ? new Response("forbidden", { status: 403 }) : new Response(challenge);
}

export async function POST(request: Request) {
  // The signature covers the exact bytes Meta sent, so read the raw body before parsing
  const raw = await request.text();
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), process.env.META_APP_SECRET)) {
    return new Response("invalid signature", { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad request", { status: 400 });
  }
  // A failed enqueue returns 500 so Meta delivers the webhook again later
  await enqueueWhatsAppWebhook(parseWebhook(body));
  return new Response("ok");
}
