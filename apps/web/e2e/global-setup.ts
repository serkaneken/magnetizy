import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cleanupTestData } from "./db";

/** Starts the queue worker for the run: knowledge sources are indexed there, not in the web app. */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const cwd = fileURLToPath(new URL("../../worker", import.meta.url));
  // Own process group, so teardown stops pnpm, tsx and node together
  const worker = spawn("pnpm", ["exec", "tsx", "--env-file-if-exists=../../.env", "src/index.ts"], {
    cwd,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const collect = (chunk: Buffer) => {
    log += chunk.toString();
  };
  worker.stderr.on("data", collect);

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`worker did not start within 30s\n${log}`)), 30_000);
    worker.stdout.on("data", (chunk: Buffer) => {
      collect(chunk);
      if (log.includes("[worker] started")) {
        clearTimeout(timer);
        resolve();
      }
    });
    worker.on("exit", (code) => reject(new Error(`worker exited with code ${code}\n${log}`)));
  });

  return async () => {
    if (worker.pid) process.kill(-worker.pid, "SIGTERM");
    // Tests run against the dev database; leave it as we found it
    await cleanupTestData();
  };
}
