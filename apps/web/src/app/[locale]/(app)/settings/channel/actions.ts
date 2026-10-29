"use server";

import { checkWhatsAppNumber, WhatsAppSendError } from "@ai-asistan/channels";
import { withTenant } from "@ai-asistan/db";
import { connectWhatsApp, DeliveryError, whatsappConnectionSchema } from "@ai-asistan/engines/messaging";
import { getPrimaryLocation } from "@ai-asistan/engines/onboarding";
import { LOCALES } from "@ai-asistan/shared";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireOrganizationManager } from "@/lib/session";

const localeSchema = z.enum(LOCALES);

export type WhatsAppConnectError = "invalid" | "rejected" | "unavailable" | "number_in_use";

/** Checks the number with Meta first, so a typo never shows up as "connected". */
export async function connectWhatsAppAction(
  rawLocale: string,
  input: unknown,
): Promise<{ ok: true; displayPhone: string } | { error: WhatsAppConnectError }> {
  const { tenant } = await requireOrganizationManager(localeSchema.parse(rawLocale));
  const parsed = whatsappConnectionSchema.safeParse(input);
  if (!parsed.success) return { error: "invalid" };

  // 1. Ask Meta outside any transaction
  let number;
  try {
    number = await checkWhatsAppNumber(parsed.data);
  } catch (e) {
    if (e instanceof WhatsAppSendError)
      return { error: e.code === "unavailable" ? "unavailable" : "rejected" };
    throw e;
  }

  // 2. Write
  try {
    await withTenant(tenant, async (db) => {
      const location = await getPrimaryLocation(db);
      if (!location) throw new Error("organization has no location");
      await connectWhatsApp(db, location.id, { ...parsed.data, displayPhone: number.displayPhone });
    });
  } catch (e) {
    if (e instanceof DeliveryError && e.code === "number_in_use") return { error: "number_in_use" };
    throw e;
  }
  refresh();
  return { ok: true, displayPhone: number.displayPhone };
}
