import { existsSync } from "node:fs";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const DEFAULTS = {
  DATABASE_URL: "postgres://app_user:app_user_dev@localhost:5433/ai_asistan",
  DATABASE_URL_SYSTEM: "postgres://app_system:app_system_dev@localhost:5433/ai_asistan",
  DATABASE_URL_MIGRATE: "postgres://app_owner:app_owner_dev@localhost:5433/ai_asistan",
  DATABASE_ADMIN_URL: "postgres://postgres:postgres@localhost:5433/ai_asistan",
};
for (const [key, value] of Object.entries(DEFAULTS)) process.env[key] ??= value;

export const TEST_DATABASE_NAME = process.env.TEST_DATABASE_NAME ?? "ai_asistan_test";

/** Same roles as the app, pointed at the test database. */
function testUrl(envName: keyof typeof DEFAULTS): string {
  const url = new URL(process.env[envName]!);
  url.pathname = `/${TEST_DATABASE_NAME}`;
  return url.toString();
}

export const TEST_URLS = {
  app: testUrl("DATABASE_URL"),
  system: testUrl("DATABASE_URL_SYSTEM"),
  owner: testUrl("DATABASE_URL_MIGRATE"),
  admin: testUrl("DATABASE_ADMIN_URL"),
};
