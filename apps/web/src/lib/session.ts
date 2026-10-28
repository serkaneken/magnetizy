import "server-only";
import { getDb, locationScopeFor, schema, type TenantContext } from "@ai-asistan/db";
import { and, eq } from "drizzle-orm";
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

/**
 * Signed-in member of an active organization, plus the tenant context to pass to
 * withTenant(). Sends users without an organization to create one.
 */
export async function requireOrganization() {
  const session = await requireUser();
  const orgId = session.session.activeOrganizationId;
  const locale = await getLocale();
  if (!orgId) return redirect({ href: "/onboarding/create-org", locale });

  // organizations and memberships are outside RLS (Better Auth reads them without a tenant)
  const [row] = await getDb()
    .select({ organization: schema.organizations, membership: schema.memberships })
    .from(schema.memberships)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.organizationId))
    .where(and(eq(schema.memberships.organizationId, orgId), eq(schema.memberships.userId, session.user.id)));
  if (!row) return redirect({ href: "/onboarding/create-org", locale });

  const tenant: TenantContext = {
    organizationId: row.organization.id,
    locationScope: locationScopeFor(row.membership.role, row.membership.locationIds),
  };
  return { session, organization: row.organization, membership: row.membership, tenant };
}
