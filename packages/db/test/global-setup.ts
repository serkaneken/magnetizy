import { runMigrations } from "../scripts/migrate";
import { setupRoles } from "../scripts/setup-roles";
import { TEST_DATABASE_NAME, TEST_URLS } from "./env";

export default async function setup(): Promise<void> {
  await setupRoles(TEST_URLS.admin, [TEST_DATABASE_NAME]);
  await runMigrations(TEST_URLS.owner);
}
