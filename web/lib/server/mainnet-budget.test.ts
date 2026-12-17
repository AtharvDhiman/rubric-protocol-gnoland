import { afterEach, expect, it, vi } from "vitest";
import { mainnetBudget, reserveMainnetAttempt } from "./mainnet-budget";
import { inMainnet } from "./realm-context";

afterEach(() => vi.unstubAllEnvs());

it("enforces three lifetime attempts and one per bounty across retries and concurrent workers", async () => {
  vi.stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:")
    .stubEnv("VERCEL", "").stubEnv("RUBRIC_MAINNET_AUTOPAY", "enabled");
  const id = "1".repeat(32);
  await expect(reserveMainnetAttempt(id)).rejects.toThrow();
  await inMainnet(async () => {
    vi.stubEnv("RUBRIC_MAINNET_AUTOPAY", "disabled");
    await expect(reserveMainnetAttempt(id)).rejects.toThrow();
    vi.stubEnv("RUBRIC_MAINNET_AUTOPAY", "enabled");
    await expect(reserveMainnetAttempt("invalid")).rejects.toThrow();
    expect((await mainnetBudget()).remaining).toBe(3);
    const race = (ids: string[]) => Promise.allSettled(ids.map(reserveMainnetAttempt))
      .then(results => results.filter(item => item.status === "fulfilled").length);
    expect(await race([id, id, id])).toBe(1);
    expect(await mainnetBudget(id)).toEqual({ attempted: true, remaining: 2 });
    expect(await race(["a", "b", "c", "d", "e"].map(char => char.repeat(32)))).toBe(2);
    vi.stubEnv("RUBRIC_MAINNET_VERIFIER_ADDRESS", "changed");
    await expect(reserveMainnetAttempt("f".repeat(32))).rejects.toThrow(/exhausted/);
    expect((await mainnetBudget()).remaining).toBe(0);
  });
});
