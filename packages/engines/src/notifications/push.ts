import { getDb, withTenant, type Database, type ScopedDb, type TenantContext } from "@ai-asistan/db";
import { memberships, pushSubscriptions } from "@ai-asistan/db/schema";
import { and, eq } from "drizzle-orm";
import webpush from "web-push";
import { z } from "zod";

/**
 * Web push to the business's own people: "new appointment request", "a customer is waiting".
 * Needs no third-party account: our VAPID keys sign each message and the browser vendor
 * delivers it. Notifications never break the customer's conversation: failures are logged.
 */

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().startsWith("https://").max(2000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Null until VAPID keys are set; the panel then hides the "turn on notifications" button. */
export function pushConfig(env: NodeJS.ProcessEnv = process.env): PushConfig | null {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return null;
  return {
    publicKey: VAPID_PUBLIC_KEY,
    privateKey: VAPID_PRIVATE_KEY,
    subject: VAPID_SUBJECT || "mailto:destek@example.com",
  };
}

/** Registers (or refreshes) this device for the signed-in member. */
export async function savePushSubscription(db: ScopedDb, userId: string, input: PushSubscriptionInput) {
  await db.delete(pushSubscriptions, eq(pushSubscriptions.endpoint, input.endpoint));
  await db.insert(pushSubscriptions, {
    userId,
    endpoint: input.endpoint,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
  });
}

export async function removePushSubscription(db: ScopedDb, userId: string, endpoint: string) {
  await db.delete(
    pushSubscriptions,
    and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId)),
  );
}

export interface OwnerNotification {
  /**
   * Only members who can see this location are told (owners and admins see all). Null for
   * business-wide news, such as the weekly summary: owners and admins only.
   */
  locationId: string | null;
  title: string;
  body: string;
  /** Path to open when tapped, e.g. "/tr/appointments" */
  url: string;
  /** Same tag replaces an earlier notification instead of stacking */
  tag: string;
}

export type Notifier = (ctx: TenantContext, notification: OwnerNotification) => Promise<void>;

type Sender = typeof webpush.sendNotification;

/** Devices of members allowed to see the location. */
async function devicesFor(db: ScopedDb, ctx: TenantContext, locationId: string | null) {
  const members = await db.select(memberships, eq(memberships.organizationId, ctx.organizationId));
  const allowed = new Set(
    members
      .filter(
        (m) =>
          m.role === "owner" ||
          m.role === "admin" ||
          (locationId !== null && m.locationIds.includes(locationId)),
      )
      .map((m) => m.userId),
  );
  return (await db.select(pushSubscriptions)).filter((s) => allowed.has(s.userId));
}

export function webPushNotifier(
  config: PushConfig | null = pushConfig(),
  { db: database = getDb(), send = webpush.sendNotification }: { db?: Database; send?: Sender } = {},
): Notifier {
  return async (ctx, notification) => {
    if (!config) return;
    try {
      const devices = await withTenant(ctx, (db) => devicesFor(db, ctx, notification.locationId), database);
      const payload = JSON.stringify({
        title: notification.title,
        body: notification.body,
        url: notification.url,
        tag: notification.tag,
      });
      const gone: string[] = [];
      await Promise.all(
        devices.map(async (device) => {
          try {
            await send(
              { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
              payload,
              {
                vapidDetails: config,
                TTL: 60 * 60,
                urgency: "high",
              },
            );
          } catch (e) {
            // 404/410: the browser dropped this subscription (uninstalled, permission revoked)
            const status = (e as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) gone.push(device.endpoint);
            else console.error("[push] send failed", status ?? e);
          }
        }),
      );
      if (gone.length) {
        await withTenant(
          ctx,
          async (db) => {
            for (const endpoint of gone)
              await db.delete(pushSubscriptions, eq(pushSubscriptions.endpoint, endpoint));
          },
          database,
        );
      }
    } catch (e) {
      console.error("[push] notify failed", e);
    }
  };
}
