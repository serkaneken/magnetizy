import "server-only";
import { getDb, locationScopeFor, schema, type TenantContext } from "@ai-asistan/db";
import { and, desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import type { Locale } from "@ai-asistan/shared";
import { redirect } from "@/i18n/navigation";
import { getLocale } from "next-intl/server";
import { auth } from "./auth";
import { FOUNDER_ROLE } from "./permissions";

// Data Access Layer: every server-side auth decision goes through these helpers.
// Server Actions can't read the locale from the route, so they pass it in explicitly.

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function requireUser(locale?: Locale) {
  const session = await getSession();
  if (!session) return redirect({ href: "/sign-in", locale: locale ?? (await getLocale()) });
  return session;
}

export async function requireFounder(locale?: Locale) {
  const session = await requireUser(locale);
  if (session.user.role !== FOUNDER_ROLE) {
    return redirect({ href: "/dashboard", locale: locale ?? (await getLocale()) });
  }
  return session;
}

/**
 * Signed-in member of an active organization, plus the tenant context to pass to
 * withTenant(). Sends users without an organization to create one.
 */
/** The user's most recently joined organization, for sessions without an active one. */
export async function latestOrganizationId(userId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ organizationId: schema.memberships.organizationId })
    .from(schema.memberships)
    .where(eq(schema.memberships.userId, userId))
    .orderBy(desc(schema.memberships.createdAt))
    .limit(1);
  return row?.organizationId ?? null;
}

export async function isMember(organizationId: string, userId: string): Promise<boolean> {
  return (await membershipIn(organizationId, userId)) !== null;
}

async function membershipIn(organizationId: string, userId: string) {
  // organizations and memberships are outside RLS (Better Auth reads them without a tenant)
  const [row] = await getDb()
    .select({ organization: schema.organizations, membership: schema.memberships })
    .from(schema.memberships)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.organizationId))
    .where(and(eq(schema.memberships.organizationId, organizationId), eq(schema.memberships.userId, userId)));
  return row ?? null;
}

export async function requireOrganization(explicitLocale?: Locale) {
  const session = await requireUser(explicitLocale);
  const locale = explicitLocale ?? (await getLocale());
  const active = session.session.activeOrganizationId;
  // The active organization can be missing (older sessions) or gone (deleted, membership removed):
  // continue in the latest one rather than bouncing between pages
  let row = active ? await membershipIn(active, session.user.id) : null;
  if (!row) {
    const latest = await latestOrganizationId(session.user.id);
    row = latest ? await membershipIn(latest, session.user.id) : null;
  }
  if (!row) return redirect({ href: "/onboarding/create-org", locale });

  const tenant: TenantContext = {
    organizationId: row.organization.id,
    locationScope: locationScopeFor(row.membership.role, row.membership.locationIds),
  };
  return { session, organization: row.organization, membership: row.membership, tenant };
}

/** Members who configure the whole business (owner, admin); others go back to the dashboard. */
export async function requireOrganizationManager(locale?: Locale) {
  const org = await requireOrganization(locale);
  if (org.tenant.locationScope !== "all") {
    return redirect({ href: "/dashboard", locale: locale ?? (await getLocale()) });
  }
  return org;
}
