import { runMigrations } from "../scripts/migrate";
import { TEST_DATABASE_URL } from "./env";

export default async function setup(): Promise<void> {
  await runMigrations(TEST_DATABASE_URL);
}
