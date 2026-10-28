import "server-only";
import { getDb, withTenant } from "@ai-asistan/db";
import * as schema from "@ai-asistan/db/schema";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin, organization } from "better-auth/plugins";
import { desc, eq } from "drizzle-orm";
import { FOUNDER_ROLE, orgAc, orgRoles, platformAc, platformRoles } from "./permissions";

const TRIAL_DAYS = 7;
const DEFAULT_LOCATION_NAME = "Ana şube";

function founderEmails(): Set<string> {
  return new Set(
    (process.env.FOUNDER_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export const auth = betterAuth({
  database: drizzleAdapter(getDb(), { provider: "pg", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  // In dev, Next falls back to another port when 3000 is taken; trust any local port
  trustedOrigins: process.env.NODE_ENV === "development" ? ["http://localhost:*"] : [],
  advanced: { database: { generateId: "uuid" } },
  user: { modelName: "users" },
  session: { modelName: "sessions" },
  account: { modelName: "accounts" },
  verification: { modelName: "verifications" },
  databaseHooks: {
    session: {
      create: {
        // A new sign-in continues in the user's most recent organization instead of asking to create one
        before: async (session) => {
          const [latest] = await getDb()
            .select({ organizationId: schema.memberships.organizationId })
            .from(schema.memberships)
            .where(eq(schema.memberships.userId, session.userId))
            .orderBy(desc(schema.memberships.createdAt))
            .limit(1);
          return { data: { ...session, activeOrganizationId: latest?.organizationId ?? null } };
        },
      },
    },
    user: {
      create: {
        before: async (user) => ({
          data: founderEmails().has(user.email.toLowerCase()) ? { ...user, role: FOUNDER_ROLE } : user,
        }),
      },
    },
  },
  plugins: [
    admin({ ac: platformAc, roles: platformRoles, adminRoles: [FOUNDER_ROLE], defaultRole: "user" }),
    organization({
      ac: orgAc,
      roles: orgRoles,
      creatorRole: "owner",
      schema: {
        organization: { modelName: "organizations" },
        member: { modelName: "memberships" },
        invitation: { modelName: "invitations" },
      },
      organizationHooks: {
        afterCreateOrganization: async ({ organization: org }) => {
          const trialEndsAt = new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
          await getDb()
            .update(schema.organizations)
            .set({ trialEndsAt })
            .where(eq(schema.organizations.id, org.id));
          // Every organization starts with one location; single-location businesses never see the concept
          await withTenant({ organizationId: org.id, locationScope: "all" }, (db) =>
            db.insert(schema.locations, { name: DEFAULT_LOCATION_NAME }),
          );
        },
      },
    }),
    // Must stay last: lets Server Actions set auth cookies
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
