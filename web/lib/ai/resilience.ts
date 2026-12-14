import { createHash } from "node:crypto";

export type CircuitState = "closed" | "open" | "half-open";

export class ProviderCircuitBreaker {
  private readonly states = new Map<
    string,
    { state: CircuitState; failures: number; openedAt: number; lastError: string }
  >();

  constructor(
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  status(providerKey: string): { state: CircuitState; failures: number; lastError: string } {
    const entry = this.states.get(providerKey);
    if (!entry) return { state: "closed", failures: 0, lastError: "" };
    if (entry.state === "open" && this.now() - entry.openedAt >= this.cooldownMs) {
      return { state: "half-open", failures: entry.failures, lastError: entry.lastError };
    }
    return { state: entry.state, failures: entry.failures, lastError: entry.lastError };
  }

  allowRequest(providerKey: string): boolean {
    const entry = this.states.get(providerKey);
    if (!entry || entry.state === "closed") return true;
    if (entry.state === "half-open" || this.status(providerKey).state === "open") return false;
    entry.state = "half-open";
    return true;
  }

  recordSuccess(providerKey: string): void {
    this.states.set(providerKey, { state: "closed", failures: 0, openedAt: 0, lastError: "" });
  }

  recordFailure(providerKey: string, reason: string): void {
    const prev = this.states.get(providerKey);
    const failures = (prev?.failures ?? 0) + 1;
    if (failures >= this.failureThreshold || prev?.state === "half-open") {
      this.states.set(providerKey, { state: "open", failures, openedAt: this.now(), lastError: reason.slice(0, 200) });
    } else {
      this.states.set(providerKey, { state: "closed", failures, openedAt: 0, lastError: reason.slice(0, 200) });
    }
  }

  snapshot() {
    return Array.from(this.states.entries()).map(([provider, value]) => ({
      provider,
      ...this.status(provider),
      openedAt: value.openedAt || null,
    }));
  }

  reset() {
    this.states.clear();
  }
}

export const sharedCircuitBreaker = new ProviderCircuitBreaker();

export class MemoryRequestCache<T> {
  private readonly items = new Map<string, { value: T; expiresAt: number }>();

  constructor(private readonly maxEntries = 200, private readonly now: () => number = Date.now) {}

  get(key: string): T | null {
    const entry = this.items.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.items.delete(key);
      return null;
    }
    // LRU touch
    this.items.delete(key);
    this.items.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs = 15 * 60_000): void {
    if (this.items.size >= this.maxEntries) {
      const oldest = this.items.keys().next().value;
      if (oldest) this.items.delete(oldest);
    }
    this.items.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  clear() {
    this.items.clear();
  }
}

export function aiCacheKey(parts: {
  policy: string;
  provider: string;
  model: string;
  rubricHash: string;
  submissionHash: string;
}): string {
  return createHash("sha256")
    .update(JSON.stringify([parts.policy, parts.provider, parts.model, parts.rubricHash, parts.submissionHash]))
    .digest("hex");
}
