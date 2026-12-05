import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@lurk/shared"],
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  // Don't let `next dev` write AGENTS.md files into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
