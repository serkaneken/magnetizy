import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@ai-asistan/ai", "@ai-asistan/db", "@ai-asistan/engines", "@ai-asistan/shared"],
  // Node-only packages (Redis client, PDF.js) are loaded at runtime instead of bundled
  serverExternalPackages: ["bullmq", "ioredis", "unpdf"],
  experimental: {
    // PDF uploads for the knowledge base (10 MB) plus multipart overhead
    serverActions: { bodySizeLimit: "11mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
