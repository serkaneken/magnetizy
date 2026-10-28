import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements as platformStatements, userAc } from "better-auth/plugins/admin/access";
import { defaultStatements as orgStatements, ownerAc } from "better-auth/plugins/organization/access";

// Shared by the server auth config and the client so role checks agree.

/** Per-organization roles (memberships.role). */
export const orgAc = createAccessControl(orgStatements);
export const orgRoles = {
  owner: orgAc.newRole(ownerAc.statements),
  // Staff run the inbox day to day but cannot manage the organization or its members.
  staff: orgAc.newRole({}),
};

/** Platform-level role (users.role) that unlocks /admin. */
export const FOUNDER_ROLE = "founder";
export const platformAc = createAccessControl(platformStatements);
export const platformRoles = {
  [FOUNDER_ROLE]: platformAc.newRole(adminAc.statements),
  user: platformAc.newRole(userAc.statements),
};
