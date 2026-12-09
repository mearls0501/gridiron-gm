import type { NextConfig } from "next";
import { execSync } from "node:child_process";

// The build stamp Settings and the bug report show. Vercel exposes the git
// metadata to the build; a local build asks git; anything else reads "dev".
function localSha(): string {
  try {
    return execSync("git rev-parse HEAD", { cwd: __dirname, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

// outputFileTracingRoot pins the workspace root to v2 — the repo also holds
// the v1 build (and its lockfile) at the top level, and without this Next
// guesses the repo root and warns about it on every dev start.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: __dirname,
  env: {
    NEXT_PUBLIC_BUILD_SHA: process.env.VERCEL_GIT_COMMIT_SHA || localSha() || "dev",
    NEXT_PUBLIC_BUILD_ENV: process.env.VERCEL_ENV || "local",
    NEXT_PUBLIC_BUILD_REF: process.env.VERCEL_GIT_COMMIT_REF || "",
  },
  // ESLint is not a dependency (AGENTS.md: no new packages), so the build's
  // lint step can only print "ESLint must be installed". Types are still
  // checked; `tsc --noEmit` runs in the gate.
  eslint: { ignoreDuringBuilds: true },
  // Closed beta: no page should be indexed. Paired with robots.txt
  // (app/robots.ts) and the robots meta in app/layout.tsx.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
  async redirects() {
    return [
      { source: "/season-review", destination: "/recap", permanent: false },
    ];
  },
};
export default nextConfig;
