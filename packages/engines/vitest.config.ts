import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    // Integration tests share the test database with @ai-asistan/db; run files sequentially
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
