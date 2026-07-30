import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Curriculum JSON is read from disk by server components at request time.
  outputFileTracingIncludes: {
    "/**": ["./content/**/*"],
  },
  eslint: {
    // Lint runs as its own CI step; don't fail production builds on style rules.
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
