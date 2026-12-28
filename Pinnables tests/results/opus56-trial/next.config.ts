import type { NextConfig } from "next";

// PINNABLES_STAMP=1 runs the Pinnables build plugin; without it this is the benchmark's own config.
const stamp = process.env.PINNABLES_STAMP === "1";

const nextConfig: NextConfig = {
  compiler: { styledComponents: true },
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  ...(stamp ? { turbopack: { rules: { "*.tsx": { loaders: ["./pin-loader.cjs"] } } } } : {}),
};

export default nextConfig;
