import { isIP } from "node:net";

const blockedV4 = [
  [0, 0, 0, 0, 8], [10, 0, 0, 0, 8], [100, 64, 0, 0, 10], [127, 0, 0, 0, 8], [169, 254, 0, 0, 16],
  [172, 16, 0, 0, 12], [192, 0, 0, 0, 24], [192, 0, 2, 0, 24], [192, 88, 99, 0, 24], [192, 168, 0, 0, 16],
  [198, 18, 0, 0, 15], [198, 51, 100, 0, 24], [203, 0, 113, 0, 24], [224, 0, 0, 0, 3],
];

const ipNumber = (parts: number[]) => parts.reduce((sum, part) => ((sum << 8) | part) >>> 0, 0);

/** Check whether an IPv4 string lies outside private, reserved, loopback, and metadata ranges. */
export function publicIpv4(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const value = ipNumber(parts);
  return !blockedV4.some(([a, b, c, d, bits]) => value >>> (32 - bits) === ipNumber([a, b, c, d]) >>> (32 - bits));
}

/** Check whether an IPv6 string (or IPv4-mapped IPv6) is publicly routable. */
export function publicIpv6(address: string) {
  const lower = address.toLowerCase().split("%")[0];
  if (lower === "::" || lower === "::1") return false;
  if (lower.startsWith("::ffff:")) return publicIpv4(lower.slice(7));
  if (lower.startsWith("fc") || lower.startsWith("fd")) return false;
  if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) return false;
  if (lower.startsWith("ff")) return false;
  if (lower.startsWith("64:ff9b:")) return false;
  if (lower.startsWith("2001:db8:")) return false;
  return isIP(lower) === 6;
}

/** Check whether either an IPv4 or IPv6 literal is publicly routable. */
export function isPublicIp(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return publicIpv4(address);
  if (kind === 6) return publicIpv6(address);
  return false;
}

/** Validate that a remote verification target is credential-free HTTPS with a public DNS hostname. */
export function validateRemoteHttpsUrl(source: string): URL {
  if (!source || source.length > 2048) throw new Error("Provide a bounded HTTPS URL.");
  const url = new URL(source);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !/^[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9]+(?:[a-z0-9-]*[a-z0-9])?)+\.[a-z]{2,63}$|^[a-z0-9-]+\.[a-z]{2,63}$/.test(
      url.hostname,
    ) ||
    /\.(?:local|localhost|internal|invalid|test|example|home|lan)$/.test(url.hostname)
  ) {
    throw new Error("Choose a public DNS hostname and a credential-free HTTPS URL.");
  }
  return url;
}
