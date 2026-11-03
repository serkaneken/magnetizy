"use server";

import { withTenant } from "@ai-asistan/db";
import { pushSubscriptions } from "@ai-asistan/db/schema";
import { eq } from "drizzle-orm";
import { loadWeeklySummary, summaryNotification } from "@ai-asistan/engines/metrics";
import { pushConfig, webPushNotifier } from "@ai-asistan/engines/notifications";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { requireOrganizationManager } from "@/lib/session";

/** "This is what lands on your phone every Monday": sends the current summary now. */
export async function sendSummaryNowAction(
  rawLocale: string,
): Promise<{ ok: true } | { error: "no_device" | "not_configured" }> {
  const { tenant, session } = await requireOrganizationManager(z.enum(LOCALES).parse(rawLocale));
  if (!pushConfig()) return { error: "not_configured" };
  const { summary, devices } = await withTenant(tenant, async (db) => ({
    summary: (await loadWeeklySummary(db)).summary,
    devices: await db.select(pushSubscriptions, eq(pushSubscriptions.userId, session.user.id)),
  }));
  // Nothing would arrive: say so instead of "sent"
  if (!devices.length) return { error: "no_device" };
  const { title, body } = summaryNotification(summary);
  await webPushNotifier()(tenant, {
    locationId: null,
    title,
    body,
    url: "/tr/summary",
    tag: "weekly-preview",
  });
  return { ok: true };
}
