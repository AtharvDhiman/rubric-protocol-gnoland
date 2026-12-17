import { afterEach, expect, it, vi } from "vitest";
import { fundedAttempts, mainnetAttemptLimit, mainnetBudget, reserveMainnetAttempt } from "./mainnet-budget";
import { inMainnet } from "./realm-context";

afterEach(() => vi.unstubAllEnvs());

it("enforces three lifetime attempts and one per bounty across retries and concurrent workers", async () => {
  vi.stubEnv("DATABASE_URL", "").stubEnv("POSTGRES_URL", "").stubEnv("RUBRIC_DB_PATH", ":memory:")
    .stubEnv("VERCEL", "").stubEnv("RUBRIC_MAINNET_AUTOPAY", "enabled")
    .stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", undefined);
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
    vi.stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", "11");
    expect((await mainnetBudget()).remaining).toBe(8);
    await expect(reserveMainnetAttempt(id)).rejects.toThrow(/exhausted/);
    expect(await race(Array.from({length: 20}, (_, index) => (100 + index).toString(16).padStart(32, "0")))).toBe(8);
    vi.stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", "1");
    expect(await mainnetBudget(id)).toEqual({ attempted: true, remaining: 0 });
    vi.stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", "11");
    await expect(reserveMainnetAttempt("2".repeat(32))).rejects.toThrow(/exhausted/);
  });
});

it("fails closed on invalid ceilings and never counts unfunded signatures", () => {
  for (const value of ["0", "-1", " 11", "1e1", "1.2", "12", "Infinity", ""]) {
    vi.stubEnv("RUBRIC_MAINNET_ATTEMPT_LIMIT", value);
    expect(mainnetAttemptLimit()).toBe(0);
  }
  expect(fundedAttempts(10, {balance: 808_300, fee: 20_000})).toBe(2);
  expect(fundedAttempts(10, {balance: 2_708_300, fee: 20_000})).toBe(10);
  expect(fundedAttempts(2, {balance: 2_708_300, fee: 20_000})).toBe(2);
  expect(fundedAttempts(10, {balance: 270_000, fee: 20_001})).toBe(0);
  expect(fundedAttempts(10, {balance: 269_999, fee: 0})).toBe(0);
  expect(fundedAttempts(10, null)).toBe(0);
});
