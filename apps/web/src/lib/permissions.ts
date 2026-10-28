import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements as platformStatements, userAc } from "better-auth/plugins/admin/access";
import {
  adminAc as orgAdminAc,
  defaultStatements as orgStatements,
  ownerAc,
} from "better-auth/plugins/organization/access";

// Shared by the server auth config and the client so role checks agree.

/**
 * Per-organization roles (memberships.role). Location visibility is enforced separately
 * by RLS: owner/admin see every location, the others only memberships.location_ids
 * (see locationScopeFor in @ai-asistan/db).
 */
export const orgAc = createAccessControl(orgStatements);
export const orgRoles = {
  owner: orgAc.newRole(ownerAc.statements),
  admin: orgAc.newRole(orgAdminAc.statements),
  // Runs their assigned locations; cannot manage the organization or its members.
  location_manager: orgAc.newRole({}),
  // Works the inbox of their assigned locations.
  staff: orgAc.newRole({}),
};

/** Platform-level role (users.role) that unlocks /admin. */
export const FOUNDER_ROLE = "founder";
export const platformAc = createAccessControl(platformStatements);
export const platformRoles = {
  [FOUNDER_ROLE]: platformAc.newRole(adminAc.statements),
  user: platformAc.newRole(userAc.statements),
};
