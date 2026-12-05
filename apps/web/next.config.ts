import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@lurk/shared"],
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  // Vercel functions read migrations and the fixture catalog from disk at runtime.
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*", "../../data/fixtures/**/*"] },
  // Don't let `next dev` write AGENTS.md files into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
