import path from "node:path";
import type { NextConfig } from "next";
const browserPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' chrome-extension: moz-extension: https://cdn.jsdelivr.net",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://rpc.gno.land https://rpc.onyx.testnets.gno.land https://gno.rpc.testnet.cumulo.me http://127.0.0.1:26657 https://cdn.jsdelivr.net https://tessdata.projectnaptha.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/proof": ["./public/proofs/onyx-v25-panel.json"],
    "/v24/proof": ["./public/proofs/onyx-v25-panel.json"],
    "/v25/proof": ["./public/proofs/onyx-v25-panel.json"],
    "/api/v25/proof": ["./public/proofs/onyx-v25-panel.json"],
    "/api/v25/proof-badge": ["./public/proofs/onyx-v25-panel.json"],
    "/api/circuit": ["./.rubric-tools/gnokey"],
    "/api/mainnet/circuit": ["./.rubric-tools/gnokey"],
    "/api/mainnet/circuit/health": ["./.rubric-tools/gnokey"],
    "/api/v24/circuit": ["./.rubric-tools/gnokey"],
    "/api/v25/circuit": ["./.rubric-tools/gnokey"],
    "/api/v25/circuit/health": ["./.rubric-tools/gnokey"],
    "/api/v25/workflows": ["./.rubric-tools/gnokey"],
    "/api/circuit/health": ["./.rubric-tools/gnokey"],
    "/api/circuit/monitor": ["./.rubric-tools/gnokey"],
  },
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: browserPolicy }] : []),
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
