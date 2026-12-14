import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { readJsonPointer } from "../lib/artifact-data";
import { isPublicIp, publicIpv4, publicIpv6, validateRemoteHttpsUrl } from "../lib/server/remote-guard";

export { isPublicIp, publicIpv4, publicIpv6, validateRemoteHttpsUrl };

const maxBytes = 200_000;

async function resolvePublicAddresses(hostname: string) {
  const entries = await Promise.race([
    lookup(hostname, { all: true }),
    new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error("DNS resolution timed out.")), 2500);
      timer.unref();
    }),
  ]);
  const ips = [...new Set(entries.map((entry) => entry.address))];
  if (!ips.length || ips.length > 16 || !ips.every(isPublicIp)) {
    throw new Error("The public hostname did not resolve exclusively to supported public IP addresses.");
  }
  return ips.map((address) => ({ address, family: isIP(address) as 4 | 6 }));
}

function argFlag(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function inspect() {
  const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const source = positional[0] ?? argFlag("url") ?? "";
  const mode = argFlag("mode") ?? positional[1] ?? "website";
  const check = argFlag("pointer") ?? argFlag("text") ?? positional[2] ?? "";
  if (!source || !["website", "json", "rest-api"].includes(mode) || check.length > 240) {
    throw new Error(
      "Usage: inspect-remote-evidence <https-url> [--mode=website|json|rest-api] [--pointer=/path | --text=phrase] [--status=200] [--header=key:val] [--expect=val]",
    );
  }
  const expectedStatus = Number(argFlag("status") ?? 0);
  const requiredHeader = argFlag("header");
  const jsonExpect = argFlag("json-expect") ?? argFlag("expect");

  const url = validateRemoteHttpsUrl(source);
  const resolved = await resolvePublicAddresses(url.hostname);
  const pinned = resolved[0];

  const response = await new Promise<{
    code: number;
    kind: string;
    data: Buffer;
    headers: Record<string, string | string[] | undefined>;
  }>((resolve, reject) => {
    const http = request(
      url,
      {
        family: pinned.family,
        maxHeaderSize: 8192,
        agent: false,
        rejectUnauthorized: true,
        lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family),
        headers: {
          Accept: mode === "website" ? "text/html, text/plain" : "application/json",
          "Accept-Encoding": "identity",
          "User-Agent": "Rubric-Remote-Inspector/2",
        },
        signal: AbortSignal.timeout(6000),
      },
      (res) => {
        const code = res.statusCode ?? 0;
        if (code >= 300 && code < 400) {
          res.destroy();
          reject(new Error("Redirects are refused to prevent SSRF bypass."));
          return;
        }
        const kind = String(res.headers["content-type"] ?? "")
          .split(";")[0]
          .trim()
          .toLowerCase();
        const isJson = kind === "application/json" || /^application\/[a-z0-9.+-]+\+json$/.test(kind);
        const valid = mode === "website" ? ["text/html", "text/plain"].includes(kind) : isJson;
        const expectedOk = expectedStatus ? code === expectedStatus : code >= 200 && code < 300;
        if (
          !expectedOk ||
          !valid ||
          (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity") ||
          Number(res.headers["content-length"] ?? 0) > maxBytes
        ) {
          res.destroy();
          reject(new Error(`Unexpected response status (${code}) or MIME (${kind}).`));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) res.destroy(new Error("Response exceeded the 200 KB size limit."));
          else chunks.push(chunk);
        });
        res.once("error", reject);
        res.once("end", () =>
          resolve({ code, kind, data: Buffer.concat(chunks), headers: res.headers }),
        );
      },
    );
    http.once("error", reject);
    http.end();
  });

  const text = new TextDecoder("utf-8", { fatal: true }).decode(response.data);
  const body = mode === "website" ? undefined : JSON.parse(text);
  const digest = createHash("sha256").update(response.data).digest("hex");
  const checks: { rule: string; status: "pass" | "fail"; detail: string }[] = [
    { rule: "TLS & status", status: "pass", detail: `HTTP ${response.code} (${response.kind}) pinned to ${pinned.address}` },
  ];

  if (requiredHeader) {
    const [hName, hExpected] = requiredHeader.split(":").map((s) => s.trim());
    const actual = String(response.headers[hName.toLowerCase()] ?? "");
    const ok = hExpected ? actual.toLowerCase().includes(hExpected.toLowerCase()) : Boolean(actual);
    checks.push({ rule: `Header ${hName}`, status: ok ? "pass" : "fail", detail: ok ? `Matched header (${actual.slice(0, 80)})` : "Expected header missing or mismatched" });
  }

  let pointerValue: unknown;
  if (check && mode === "website") {
    const ok = text.includes(check);
    checks.push({ rule: `Text contains: ${check}`, status: ok ? "pass" : "fail", detail: ok ? "Text matched." : "Text absent." });
  } else if (check && (mode === "json" || mode === "rest-api")) {
    pointerValue = readJsonPointer(body, check);
    const exists = pointerValue !== undefined;
    let expectOk = exists;
    if (exists && jsonExpect !== undefined) {
      expectOk = JSON.stringify(pointerValue) === jsonExpect || String(pointerValue) === jsonExpect;
    }
    checks.push({
      rule: `JSON Pointer ${check}`,
      status: expectOk ? "pass" : "fail",
      detail: expectOk ? `Matched value: ${JSON.stringify(pointerValue).slice(0, 120)}` : "JSON pointer missing or unexpected value.",
    });
  }

  console.log(
    JSON.stringify(
      {
        version: 2,
        evidenceId: digest,
        sha256: digest,
        evidenceType: mode,
        source: url.href,
        capturedAt: new Date().toISOString(),
        adapterVersion: "rubric-isolated-https/2",
        verificationPolicy: "rubric-evidence-v2",
        privacy: "public",
        availability: "observed",
        findings: [
          { label: "HTTP status", value: response.code },
          { label: "Content-Type", value: response.kind },
          { label: "Bytes", value: response.data.length },
          { label: "CSP header present", value: String(Boolean(response.headers["content-security-policy"])) },
          { label: "X-Content-Type-Options nosniff", value: String(response.headers["x-content-type-options"] === "nosniff") },
        ],
        checks,
        limitations: [
          "Single read-only HTTPS observation pinned to validated public IP without redirects, cookies, or local credentials.",
          "Does not establish permanent future availability and is not an autonomous settlement attestation.",
        ],
      },
      null,
      2,
    ),
  );
}

const isEntry = process.argv[1]?.replace(/\\/g, "/").endsWith("inspect-remote-evidence.mts");
if (isEntry) {
  inspect().catch((error) => {
    console.error(error instanceof Error ? error.message : "Remote inspection failed.");
    process.exitCode = 1;
  });
}
