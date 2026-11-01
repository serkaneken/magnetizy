import type { Queryable } from "@ai-asistan/db";
import { passwordResets, users } from "@ai-asistan/db/schema";
import { lookupHash } from "@ai-asistan/shared/crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";

/**
 * "I forgot my password" without an email service: the founder makes a one-time link and
 * sends it to the owner on WhatsApp. Valid for 24 hours; a new link replaces older ones.
 * Setting the password itself is left to the auth library, which owns password hashing.
 */

export const RESET_HOURS = 24;
export const resetTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
export const newPasswordSchema = z.string().min(8).max(128);

export async function createPasswordReset(
  tx: Queryable,
  input: { userId: string; createdByUserId: string },
  now: Date = new Date(),
): Promise<string> {
  const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, input.userId));
  if (!user) throw new Error("unknown user");
  // Only the newest link works
  await tx
    .update(passwordResets)
    .set({ usedAt: now })
    .where(and(eq(passwordResets.userId, input.userId), isNull(passwordResets.usedAt)));
  const token = randomBytes(24).toString("base64url");
  await tx.insert(passwordResets).values({
    userId: input.userId,
    tokenHash: lookupHash(token),
    expiresAt: new Date(now.getTime() + RESET_HOURS * 3_600_000),
    createdByUserId: input.createdByUserId,
  });
  return token;
}

/** Whose password an unused, unexpired link resets; null otherwise. */
export async function findPasswordReset(
  tx: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<{ userId: string; name: string; email: string } | null> {
  if (!resetTokenSchema.safeParse(token).success) return null;
  const [row] = await tx
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(passwordResets)
    .innerJoin(users, eq(users.id, passwordResets.userId))
    .where(
      and(
        eq(passwordResets.tokenHash, lookupHash(token)),
        isNull(passwordResets.usedAt),
        gt(passwordResets.expiresAt, now),
      ),
    );
  return row ?? null;
}

/** Spends the link in one statement and returns whose password to set; null when not valid. */
export async function consumePasswordReset(
  tx: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<string | null> {
  if (!resetTokenSchema.safeParse(token).success) return null;
  const [spent] = await tx
    .update(passwordResets)
    .set({ usedAt: now })
    .where(
      and(
        eq(passwordResets.tokenHash, lookupHash(token)),
        isNull(passwordResets.usedAt),
        gt(passwordResets.expiresAt, now),
      ),
    )
    .returning({ userId: passwordResets.userId });
  return spent?.userId ?? null;
}
