import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  devIndicators: false,
  // In production Caddy sends /api to the API before Next sees it; this
  // rewrite does the same job in development.
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${process.env.API_URL ?? "http://localhost:8080"}/:path*` },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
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

export default nextConfig;
