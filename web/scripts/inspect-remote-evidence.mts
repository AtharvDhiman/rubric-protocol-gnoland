import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { readJsonPointer } from "../lib/artifact-data";

const maxBytes = 200000;
const blocked = [
  [0, 0, 0, 0, 8], [10, 0, 0, 0, 8], [100, 64, 0, 0, 10], [127, 0, 0, 0, 8], [169, 254, 0, 0, 16],
  [172, 16, 0, 0, 12], [192, 0, 0, 0, 24], [192, 0, 2, 0, 24], [192, 88, 99, 0, 24], [192, 168, 0, 0, 16],
  [198, 18, 0, 0, 15], [198, 51, 100, 0, 24], [203, 0, 113, 0, 24], [224, 0, 0, 0, 3],
];

const ipNumber = (parts: number[]) => parts.reduce((sum, part) => ((sum << 8) | part) >>> 0, 0);
function publicAddress(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const value = ipNumber(parts);
  return !blocked.some(([a, b, c, d, bits]) => value >>> (32 - bits) === ipNumber([a, b, c, d]) >>> (32 - bits));
}

async function inspect() {
  const [source, mode = "website", check = ""] = process.argv.slice(2);
  if (!source || !["website", "json"].includes(mode) || check.length > 240 || source.length > 2048)
    throw new Error("Usage: inspect-remote-evidence <https-url> <website|json> [required text or JSON pointer]");
  const url = new URL(source);
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash || url.search ||
    !/^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+\.[a-z]{2,63}$|^[a-z0-9-]+\.[a-z]{2,63}$/.test(url.hostname) ||
    /\.(?:local|localhost|internal|invalid|test|example|home|lan)$/.test(url.hostname))
    throw new Error("Choose a public DNS hostname and a credential-free HTTPS URL without a query.");
  const addresses = await Promise.race([
    lookup(url.hostname, { family: 4, all: true }).then(entries => [...new Set(entries.map(entry => entry.address))]),
    new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error("DNS resolution timed out.")), 2500);
      timer.unref();
    }),
  ]);
  if (!addresses.length || addresses.length > 16 || !addresses.every(publicAddress))
    throw new Error("The public hostname did not resolve exclusively to supported public IPv4 addresses.");

  const response = await new Promise<{ code: number; kind: string; data: Buffer; csp: boolean; noSniff: boolean }>((resolve, reject) => {
    // Connect directly to the checked address. TLS verifies the requested hostname and the URL keeps that HTTP Host.
    const http = request(url, {
      family: 4, maxHeaderSize: 8192, agent: false,
      lookup: (_hostname, _options, callback) => callback(null, addresses[0], 4),
      headers: { Accept: mode === "json" ? "application/json" : "text/html, text/plain", "Accept-Encoding": "identity" },
      signal: AbortSignal.timeout(6000),
    }, res => {
      const code = res.statusCode ?? 0;
      const kind = String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
      const valid = mode === "json" ? kind === "application/json" || /^application\/[a-z0-9.+-]+\+json$/.test(kind)
        : ["text/html", "text/plain"].includes(kind);
      if (code < 200 || code >= 300 || !valid || (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") ||
        Number(res.headers["content-length"] ?? 0) > maxBytes) {
        res.destroy();
        reject(new Error("Expected a direct 2xx response with the requested MIME type and supported size."));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) res.destroy(new Error("Response exceeded the size limit."));
        else chunks.push(chunk);
      });
      res.once("error", reject);
      res.once("end", () => resolve({ code, kind, data: Buffer.concat(chunks), csp: Boolean(res.headers["content-security-policy"]),
        noSniff: res.headers["x-content-type-options"] === "nosniff" }));
    });
    http.once("error", reject);
    http.end();
  });
  const text = new TextDecoder("utf-8", { fatal: true }).decode(response.data);
  const body = mode === "json" ? JSON.parse(text) : undefined;
  const digest = createHash("sha256").update(response.data).digest("hex");
  console.log(JSON.stringify({
    version: 1, source: url.href, type: mode, capturedAt: new Date().toISOString(), evidenceId: digest, sha256: digest,
    adapter: "rubric-isolated-https/1", availability: "observed", privacy: "public-url",
    findings: { status: response.code, mime: response.kind, bytes: response.data.length, cspHeader: response.csp,
      noSniffHeader: response.noSniff, ...(check && mode === "website" ? { markupContains: text.includes(check) } : {}),
      ...(check && mode === "json" ? { pointerFound: readJsonPointer(body, check) !== undefined } : {}),
      ...(mode === "website" && response.kind === "text/html" ? { hasTitleElement: /<title\b[^>]*>[^<]{1,200}<\/title\s*>/i.test(text),
        hasDocumentLanguage: /<html\b[^>]*\blang\s*=\s*["'][a-z-]{1,30}["']/i.test(text) } : {}),
    },
    limitations: ["A single read-only HTTPS observation. Markup checks do not execute JavaScript. The manifest is not a settlement attestation."],
  }, null, 2));
}
inspect().catch(error => { console.error(error.message); process.exitCode = 1; });
