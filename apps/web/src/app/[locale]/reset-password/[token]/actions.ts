"use server";

import { withSystemAccess } from "@ai-asistan/db";
import { consumePasswordReset, newPasswordSchema } from "@ai-asistan/engines/founder";
import { LOCALES } from "@ai-asistan/shared";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { setUserPassword } from "@/lib/password";

export type ResetState = { error: "mismatch" | "too_short" | "invalid" } | null;

export async function resetPasswordAction(
  rawLocale: string,
  token: string,
  _prev: ResetState,
  form: FormData,
): Promise<ResetState> {
  const locale = z.enum(LOCALES).parse(rawLocale);
  const password = String(form.get("password") ?? "");
  if (password !== String(form.get("confirm") ?? "")) return { error: "mismatch" };
  if (!newPasswordSchema.safeParse(password).success) return { error: "too_short" };
  // Spend the link and set the password together: if setting fails, the link stays usable
  const userId = await withSystemAccess("password reset: the customer sets a new password", async (tx) => {
    const id = await consumePasswordReset(tx, token);
    if (id) await setUserPassword(id, password);
    return id;
  });
  if (!userId) return { error: "invalid" };
  return redirect({ href: "/sign-in?reset=1", locale });
}
