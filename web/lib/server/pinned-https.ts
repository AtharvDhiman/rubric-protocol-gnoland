import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { isPublicIp } from "./remote-guard";

export async function resolvePublicAddresses(hostname: string) {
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

export function readPinned(
  url: URL, pinned: { address: string; family: 4 | 6 }, mode: string, expectedStatus = 0,
) {
  const maxBytes = mode === "browser" ? 2_000_000 : 200_000;
  return new Promise<{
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
          Accept: mode === "browser" ? "*/*" : mode === "website" ? "text/html, text/plain" : "application/json",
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
        const valid = mode === "browser" || (mode === "website" ? ["text/html", "text/plain"].includes(kind) : isJson);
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
          if (size > maxBytes) res.destroy(new Error("Response exceeded its size limit."));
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
}
