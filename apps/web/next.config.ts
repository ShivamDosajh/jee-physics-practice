import path from "node:path";
import type { NextConfig } from "next";

// The repo root holds /content (config.json, syllabus.json, diagnostic.json), which the
// web app imports. Turbopack and output tracing must be allowed to reach it.
const repoRoot = path.join(__dirname, "../..");

const nextConfig: NextConfig = {
  // Cache Components is off on purpose: every page here is per-user and dynamic.
  // See DECISIONS.md.
  cacheComponents: false,
  // A second dev server (the e2e time-out test) needs its own build directory.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  outputFileTracingRoot: repoRoot,
  // Playwright and local tools hit the dev server on 127.0.0.1.
  allowedDevOrigins: ["127.0.0.1"],
  serverExternalPackages: ["postgres"],
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
