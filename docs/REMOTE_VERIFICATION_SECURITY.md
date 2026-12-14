# Safe Website, REST API & Isolated Browser Verification

Rubric keeps remote HTTP/browser inspections strictly bounded inside dedicated local runners (`web/scripts/inspect-remote-evidence.mts`, `web/scripts/inspect-browser-evidence.mts`) backed by `web/lib/server/remote-guard.ts`, never exposing an unrestricted open proxy route in serverless production.

## Security Boundaries & SSRF Controls

| Attack Vector | Mitigation Enforced |
| --- | --- |
| **Private / Loopback / Metadata IPv4** | `publicIpv4()` blocks `0.0.0.0/8`, `10/8`, `100.64/10` (CGNAT), `127/8`, `169.254/16` (cloud metadata), `172.16/12`, `192.168/16`, `198.18/15`, documentation ranges, and multicast. |
| **Private / Mapped IPv6** | `publicIpv6()` blocks `::`, `::1`, IPv4-mapped `::ffff:*` (delegating to `publicIpv4`), ULA `fc00::/7`, link-local `fe80::/10`, multicast `ff00::/8`, NAT64 `64:ff9b::`, and `2001:db8::`. |
| **DNS Rebinding** | Pre-resolves public DNS hostnames (`lookup(..., { all: true })`), validates every IP literal, pins socket `lookup` directly to the verified IP, and refuses all HTTP redirects. |
| **Credential Leakage / Port Scanning** | Requires credential-free `https://` URLs with default port 443 and rejects `.local`, `.localhost`, `.internal`, `.invalid`, `.test`, `.example`, `.home`, and `.lan`. |
| **Resource Exhaustion / Code Execution** | Strict response size caps (`200 KB`), request timeouts (`8s` HTTP / `15s` Playwright), `<= 25` browser sub-requests, ephemeral incognito Playwright profiles with zero user cookies/secrets. |

## Supported Verifications

- **Website / REST API Runner**: Verifies HTTP status, response headers (`Content-Type`, CSP, `X-Content-Type-Options`), SHA-256 digest, expected visible text, or JSON Pointer scalar equality into a Manifest v2 report.
- **Isolated Browser Runner**: Launches headless Chromium in an ephemeral incognito context, intercepts all sub-requests via `page.route` to block non-HTTPS/private IPs and enforce the 25-request budget, captures desktop + mobile viewport overflow checks, console/page errors, `axe-core` WCAG 2A/2AA violations, text/CSS selector checks, and optional SHA-256 screenshots.
