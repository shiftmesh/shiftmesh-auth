import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The local Playwright run uses a separate build directory so it does not
  // take the developer's dev-server lock or hosted .env.local session.
  ...(process.env.E2E_DIST_DIR ? { distDir: process.env.E2E_DIST_DIR } : {}),
};

export default nextConfig;
