import "server-only";
import { auth } from "@/lib/auth";

/**
 * Sets a user's password the way the auth library does it (its own hashing), then signs them
 * out everywhere, so a lost phone with an open session loses access too.
 */
export async function setUserPassword(userId: string, newPassword: string): Promise<void> {
  const ctx = await auth.$context;
  const hashed = await ctx.password.hash(newPassword);
  const user = await ctx.internalAdapter.findUserById(userId);
  if (!user) throw new Error("unknown user");
  if (await ctx.internalAdapter.findCredentialAccount(userId)) {
    await ctx.internalAdapter.updatePassword(userId, hashed);
  } else {
    await ctx.internalAdapter.createAccount({
      userId,
      providerId: "credential",
      accountId: userId,
      password: hashed,
    });
  }
  await ctx.internalAdapter.deleteUserSessions(userId);
}
