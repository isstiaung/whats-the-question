import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Gives `next dev` access to Cloudflare bindings (local miniflare D1 in .wrangler/state).
// The browser test points LOCAL_D1_PATH at a throwaway database instead.
const localD1Path = process.env.LOCAL_D1_PATH;
initOpenNextCloudflareForDev(localD1Path ? { persist: { path: localD1Path } } : undefined);

const nextConfig: NextConfig = {
  // CLAUDE.md is this project's guide for agents: `next dev` shouldn't write an AGENTS.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
