"use server";

import { withTenant } from "@ai-asistan/db";
import {
  pushSubscriptionSchema,
  removePushSubscription,
  savePushSubscription,
} from "@ai-asistan/engines/notifications";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { requireOrganization } from "@/lib/session";

const localeSchema = z.enum(LOCALES);

// Any member may get notifications; who receives which one is decided when sending, by location access.

export async function savePushAction(rawLocale: string, input: unknown): Promise<{ ok: boolean }> {
  const { tenant, session } = await requireOrganization(localeSchema.parse(rawLocale));
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  await withTenant(tenant, (db) => savePushSubscription(db, session.user.id, parsed.data));
  return { ok: true };
}

export async function removePushAction(rawLocale: string, endpoint: unknown): Promise<{ ok: boolean }> {
  const { tenant, session } = await requireOrganization(localeSchema.parse(rawLocale));
  const parsed = z.url().max(2000).safeParse(endpoint);
  if (!parsed.success) return { ok: false };
  await withTenant(tenant, (db) => removePushSubscription(db, session.user.id, parsed.data));
  return { ok: true };
}
