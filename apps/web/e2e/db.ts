import { existsSync } from "node:fs";
import { Client } from "pg";

const envFile = new URL("../../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** Test-only: grants the platform founder role, which the app only assigns at sign-up from FOUNDER_EMAILS. */
export async function makeFounder(email: string): Promise<void> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("update users set role = 'founder' where email = $1", [email]);
  } finally {
    await client.end();
  }
}
