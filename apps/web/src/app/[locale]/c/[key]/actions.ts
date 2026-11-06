"use server";

import { getEmbeddingProvider, getReplyModel } from "@ai-asistan/ai";
import { resolveChannelRoute } from "@ai-asistan/db";
import {
  bookingFormLimits,
  bookingFormSchema,
  checkRateLimits,
  handleWebchatMessage,
  loadVisitorBooking,
  submitBookingForm,
  type BookingFormProblem,
  type VisitorBooking,
  listVisitorMessages,
  visitorIdSchema,
  webchatKeySchema,
  webchatLimits,
  webchatMessageSchema,
  type TestChatMessage,
} from "@ai-asistan/engines/messaging";
import { LOCALES } from "@ai-asistan/shared";
import { headers } from "next/headers";
import { z } from "zod";
import { getRedis } from "@/lib/redis";

// Public actions: no session. The webchat key is the only thing that routes a message to a
// business, and it is resolved through the database (see resolveChannelRoute).

export interface PublicMessage {
  id: string;
  /** "closed" marks where the business ended the conversation */
  role: "customer" | "assistant" | "closed";
  content: string;
}

export type PublicChatResult =
  { messages: PublicMessage[] } | { error: "not_found" | "rate_limited" | "invalid" };

const input = z.object({ key: webchatKeySchema, visitorId: visitorIdSchema });

async function route(key: string) {
  const found = await resolveChannelRoute("webchat", key);
  return found && found.status === "active" ? found : null;
}

/**
 * Visitors see only the conversation text, never guardrail decisions or sources. Staff replies
 * appear as the business, like the assistant's: the customer talks to one business.
 */
function toPublic(messages: TestChatMessage[]): PublicMessage[] {
  return messages.map(({ id, role, content }) => ({
    id,
    role: role === "system" ? "closed" : role === "customer" ? "customer" : "assistant",
    // Marker text is shown from the visitor's own language, never stored wording
    content: role === "system" ? "" : content,
  }));
}

export async function loadVisitorChatAction(key: string, visitorId: string): Promise<PublicChatResult> {
  const parsed = input.safeParse({ key, visitorId });
  if (!parsed.success) return { error: "invalid" };
  const found = await route(parsed.data.key);
  if (!found) return { error: "not_found" };
  return { messages: toPublic(await listVisitorMessages(found, parsed.data.visitorId)) };
}

export async function sendVisitorMessageAction(
  key: string,
  visitorId: string,
  rawLocale: string,
  text: string,
): Promise<PublicChatResult> {
  const parsed = input.extend({ message: webchatMessageSchema, locale: z.enum(LOCALES) }).safeParse({
    key,
    visitorId,
    message: text,
    locale: rawLocale,
  });
  if (!parsed.success) return { error: "invalid" };
  const found = await route(parsed.data.key);
  if (!found) return { error: "not_found" };

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const exceeded = await checkRateLimits(
    getRedis(),
    webchatLimits({ connectionId: found.connectionId, visitorId: parsed.data.visitorId, ip }),
  );
  if (exceeded) return { error: "rate_limited" };

  const messages = await handleWebchatMessage(
    found,
    { visitorId: parsed.data.visitorId, message: parsed.data.message, locale: parsed.data.locale },
    { model: getReplyModel(), embedder: getEmbeddingProvider() },
  );
  return { messages: toPublic(messages) };
}

export type BookingActionResult =
  { ok: true; summary: string; when: string } | { error: BookingFormProblem | "rate_limited" | "invalid" };

/** The booking form and open-slot links: no model involved, the owner confirms every request. */
export async function requestAppointmentAction(
  key: string,
  visitorId: string,
  rawLocale: string,
  form: unknown,
): Promise<BookingActionResult> {
  const parsed = input
    .extend({ form: bookingFormSchema, locale: z.enum(LOCALES) })
    .safeParse({ key, visitorId, form, locale: rawLocale });
  if (!parsed.success) return { error: "invalid" };
  const found = await route(parsed.data.key);
  if (!found) return { error: "not_found" };

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const exceeded = await checkRateLimits(
    getRedis(),
    bookingFormLimits({ visitorId: parsed.data.visitorId, ip }),
  );
  if (exceeded) return { error: "rate_limited" };

  const result = await submitBookingForm(found, {
    visitorId: parsed.data.visitorId,
    form: parsed.data.form,
    locale: parsed.data.locale,
  });
  return "ok" in result
    ? { ok: true, summary: result.summary, when: result.when }
    : { error: result.problem };
}

export async function loadVisitorBookingAction(
  key: string,
  visitorId: string,
  rawLocale: string,
): Promise<VisitorBooking | null> {
  const parsed = input.extend({ locale: z.enum(LOCALES) }).safeParse({ key, visitorId, locale: rawLocale });
  if (!parsed.success) return null;
  const found = await route(parsed.data.key);
  return found ? loadVisitorBooking(found, parsed.data.visitorId, parsed.data.locale) : null;
}
