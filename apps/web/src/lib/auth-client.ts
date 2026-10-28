import { adminClient, organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { orgAc, orgRoles, platformAc, platformRoles } from "./permissions";

export const authClient = createAuthClient({
  plugins: [
    organizationClient({ ac: orgAc, roles: orgRoles }),
    adminClient({ ac: platformAc, roles: platformRoles }),
  ],
});
