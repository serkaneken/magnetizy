"use server";

import { withSystemAccess } from "@ai-asistan/db";
import { claimHandover, findHandover, HandoverError, handoverTokenSchema } from "@ai-asistan/engines/founder";
import { LOCALES } from "@ai-asistan/shared";
import { headers } from "next/headers";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { auth } from "@/lib/auth";
import { FOUNDER_ROLE } from "@/lib/permissions";
import { isMember, requireUser } from "@/lib/session";

/** The owner takes over the demo prepared for them; it becomes their active business. */
export async function claimAction(
  rawLocale: string,
  rawToken: string,
): Promise<{ error: "invalid" | "founder" }> {
  const locale = z.enum(LOCALES).parse(rawLocale);
  const session = await requireUser(locale);
  // The founder's own browser is often the one at hand during a visit; a demo never goes to them
  if (session.user.role === FOUNDER_ROLE) return { error: "founder" };
  const token = handoverTokenSchema.safeParse(rawToken);
  if (!token.success) return { error: "invalid" };
  let organizationId: string;
  try {
    organizationId = await withSystemAccess(
      "demo handover: the owner claims the demo prepared for them",
      (tx) => claimHandover(tx, { token: token.data, userId: session.user.id }),
      { actorUserId: session.user.id },
    );
  } catch (e) {
    if (e instanceof HandoverError) return { error: "invalid" };
    throw e;
  }
  await auth.api.setActiveOrganization({ headers: await headers(), body: { organizationId } });
  return redirect({ href: "/dashboard", locale });
}

/** The owner comes back through their (already used) link: open their business. */
export async function openClaimedAction(rawLocale: string, rawToken: string): Promise<{ error: "invalid" }> {
  const locale = z.enum(LOCALES).parse(rawLocale);
  const session = await requireUser(locale);
  const link = await withSystemAccess("demo handover: the owner returns through their link", (tx) =>
    findHandover(tx, rawToken),
  );
  if (link?.status !== "claimed" || !(await isMember(link.organizationId, session.user.id))) {
    return { error: "invalid" };
  }
  await auth.api.setActiveOrganization({
    headers: await headers(),
    body: { organizationId: link.organizationId },
  });
  return redirect({ href: "/dashboard", locale });
}
