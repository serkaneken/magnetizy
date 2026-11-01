import type { Queryable } from "@ai-asistan/db";
import { conversations, memberships, metricEvents, organizations, prospects } from "@ai-asistan/db/schema";
import { lookupHash } from "@ai-asistan/shared/crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";

/**
 * Handing a demo over: the founder built the business's page, prices and assistant before the
 * visit; when the owner says yes, a one-time link makes that demo their real account. Nothing
 * is typed twice. Runs with system access: the demo has no members until it is claimed.
 */

export const HANDOVER_DAYS = 7;
export const TRIAL_DAYS = 7;

export const handoverTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32}$/);

export class HandoverError extends Error {
  constructor(readonly code: "no_demo" | "invalid") {
    super(code);
  }
}

/** A fresh link for the prospect's demo; an earlier link stops working. */
export async function createHandover(
  tx: Queryable,
  prospectId: string,
  now: Date = new Date(),
): Promise<string> {
  const [prospect] = await tx.select().from(prospects).where(eq(prospects.id, prospectId));
  if (!prospect?.demoOrganizationId) throw new HandoverError("no_demo");
  const token = randomBytes(24).toString("base64url");
  await tx
    .update(prospects)
    .set({
      handoverTokenHash: lookupHash(token),
      handoverExpiresAt: new Date(now.getTime() + HANDOVER_DAYS * 86_400_000),
      handoverClaimedAt: null,
    })
    .where(eq(prospects.id, prospectId));
  return token;
}

/**
 * What a handover link leads to. A claimed link keeps working as the owner's way back in
 * (sign in, open the panel); it never hands the business over a second time.
 */
export type HandoverLink =
  | { status: "open"; prospectId: string; organizationId: string; businessName: string }
  | { status: "claimed"; organizationId: string; businessName: string }
  | { status: "expired" };

export async function findHandover(
  tx: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<HandoverLink | null> {
  if (!handoverTokenSchema.safeParse(token).success) return null;
  const [prospect] = await tx
    .select()
    .from(prospects)
    .where(eq(prospects.handoverTokenHash, lookupHash(token)));
  if (!prospect) return null;
  if (prospect.handoverClaimedAt) {
    if (!prospect.organizationId) return null;
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, prospect.organizationId));
    return org ? { status: "claimed", organizationId: org.id, businessName: org.name } : null;
  }
  if (!prospect.handoverExpiresAt || prospect.handoverExpiresAt <= now) return { status: "expired" };
  if (!prospect.demoOrganizationId) return null;
  const [demo] = await tx
    .select()
    .from(organizations)
    .where(eq(organizations.id, prospect.demoOrganizationId));
  if (!demo?.isDemo) return null;
  return { status: "open", prospectId: prospect.id, organizationId: demo.id, businessName: demo.name };
}

/**
 * Makes the demo the user's business: they become its owner, the trial starts now, and the
 * founder's test chats from the visit are kept out of the inbox and the results.
 */
export async function claimHandover(
  tx: Queryable,
  input: { token: string; userId: string },
  now: Date = new Date(),
): Promise<string> {
  if (!handoverTokenSchema.safeParse(input.token).success) throw new HandoverError("invalid");
  // Spend the link in one statement, so two people opening it at once cannot both claim it
  const [spent] = await tx
    .update(prospects)
    .set({ handoverClaimedAt: now })
    .where(
      and(
        eq(prospects.handoverTokenHash, lookupHash(input.token)),
        gt(prospects.handoverExpiresAt, now),
        isNull(prospects.handoverClaimedAt),
      ),
    )
    .returning({ prospectId: prospects.id, organizationId: prospects.demoOrganizationId });
  const organizationId = spent?.organizationId;
  if (!spent || !organizationId) throw new HandoverError("invalid");
  const [demo] = await tx.select().from(organizations).where(eq(organizations.id, organizationId));
  if (!demo?.isDemo) throw new HandoverError("invalid");

  await tx.insert(memberships).values({ organizationId, userId: input.userId, role: "owner" });
  await tx
    .update(organizations)
    .set({
      isDemo: false,
      // The trial and its day 3 / day 7 reports count from the moment the owner takes over
      createdAt: now,
      trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000),
    })
    .where(eq(organizations.id, organizationId));
  await tx
    .update(conversations)
    .set({ isTest: true })
    .where(eq(conversations.organizationId, organizationId));
  await tx.delete(metricEvents).where(eq(metricEvents.organizationId, organizationId));
  await tx
    .update(prospects)
    .set({
      status: "trial",
      statusChangedAt: now,
      organizationId,
      demoOrganizationId: null,
    })
    .where(eq(prospects.id, spent.prospectId));
  return organizationId;
}
