import { createHash } from "node:crypto";
import { resolvePublicAddresses, readPinned } from "../lib/server/pinned-https";
import { readJsonPointer } from "../lib/artifact-data";
import { isPublicIp, publicIpv4, publicIpv6, validateRemoteHttpsUrl } from "../lib/server/remote-guard";

export { isPublicIp, publicIpv4, publicIpv6, validateRemoteHttpsUrl };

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

  const response = await readPinned(url, pinned, mode, expectedStatus);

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
