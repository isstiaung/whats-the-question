import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

// Gives `next dev` access to Cloudflare bindings (local miniflare D1 in .wrangler/state).
initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {};

export default nextConfig;
