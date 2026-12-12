type Counter = { count: number; resetAt: number };
const counters = new Map<string, Counter>();

// A per-instance pressure limit. Durable leases and daily provider quotas are
// enforced separately because Vercel instances do not share memory.
export function throttle(request: Request, bucket: string, max: number) {
  if (process.env.VERCEL !== "1") return false;
  const ip = request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim();
  const key = bucket + ":" + (ip && /^[0-9a-f:.]{3,50}$/i.test(ip) ? ip : "unknown");
  const now = Date.now();
  if (counters.size >= 4096) {
    for (const [entry, value] of counters) if (value.resetAt <= now) counters.delete(entry);
    if (counters.size >= 4096 && !counters.has(key)) return true;
  }
  const current = counters.get(key);
  if (!current || current.resetAt <= now) {
    counters.set(key, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  return ++current.count > max;
}

export function mutationError(request: Request) {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") return 415;
  if (request.headers.get("sec-fetch-site") === "cross-site") return 403;
  const origin = request.headers.get("origin");
  const expected = process.env.RUBRIC_ORIGIN;
  if (process.env.VERCEL === "1" && origin && expected && origin !== expected) return 403;
  return null;
}
