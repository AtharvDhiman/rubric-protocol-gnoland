import path from "node:path";
import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/circuit": ["./.rubric-tools/gnokey"],
    "/api/circuit/health": ["./.rubric-tools/gnokey"],
    "/api/circuit/monitor": ["./.rubric-tools/gnokey"],
  },
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }, {
      source: "/api/:path*",
      headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" }],
    }];
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
