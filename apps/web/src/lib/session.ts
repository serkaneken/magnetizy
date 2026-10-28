import "server-only";
import { getDb, schema } from "@ai-asistan/db";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { getLocale } from "next-intl/server";
import { auth } from "./auth";
import { FOUNDER_ROLE } from "./permissions";

// Data Access Layer: every server-side auth decision goes through these helpers.

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function requireUser() {
  const session = await getSession();
  if (!session) return redirect({ href: "/sign-in", locale: await getLocale() });
  return session;
}

export async function requireFounder() {
  const session = await requireUser();
  if (session.user.role !== FOUNDER_ROLE) return redirect({ href: "/dashboard", locale: await getLocale() });
  return session;
}

/** Signed-in user with an active organization; otherwise sends them to create one. */
export async function requireOrganization() {
  const session = await requireUser();
  const orgId = session.session.activeOrganizationId;
  const org = orgId
    ? (await getDb().select().from(schema.organizations).where(eq(schema.organizations.id, orgId)))[0]
    : undefined;
  if (!org) return redirect({ href: "/onboarding/create-org", locale: await getLocale() });
  return { session, organization: org };
}
