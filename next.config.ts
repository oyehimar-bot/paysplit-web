import type { NextConfig } from "next";

const apiBaseUrl =
  process.env.NEXT_PUBLIC_API_BASE_URL ||
  "https://paysplit-be-dev-14573850302.europe-west1.run.app/api/v1";
const apiOrigin = new URL(apiBaseUrl).origin;
// Where GET /users/me/profile serves profile photos from, when that isn't the API itself.
const imageOrigin = process.env.NEXT_PUBLIC_IMAGE_ORIGIN ? new URL(process.env.NEXT_PUBLIC_IMAGE_ORIGIN).origin : null;
const imageSources = ["'self'", "data:", "blob:", apiOrigin, ...(imageOrigin ? [imageOrigin] : [])];
const connectSources = ["'self'", apiOrigin, ...(process.env.NODE_ENV === "development" ? ["ws://localhost:*", "ws://127.0.0.1:*"] : [])];
const contentSecurityPolicy = [
  "default-src 'self'",
  // Next.js emits inline bootstrap scripts; keep the allow-list narrow to this
  // app and never permit remote scripts.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src ${imageSources.join(" ")}`,
  "font-src 'self' data:",
  `connect-src ${connectSources.join(" ")}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // The Playwright run builds into its own folder, so its fake API address never ends up in a real build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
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
