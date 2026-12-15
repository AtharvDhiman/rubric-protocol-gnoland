import { GoogleGenAI, type GenerateContentParameters } from "@google/genai";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runVerdict, type RunVerdictOptions } from "./verifier";

const generateContent = vi.hoisted(() => {
  // The default timeout is read when the verifier module loads.
  vi.stubEnv("JUDGE_TIMEOUT_MS", undefined);
  vi.stubEnv("GEMINI_API_KEY", "offline-test-only");
  return vi.fn<(request: GenerateContentParameters) => Promise<{ text: string }>>();
});

vi.mock("@google/genai", () => ({
  GoogleGenAI: vi.fn(class {
    models = { generateContent };
  }),
}));

const rubric = { title: "Batch report", clauses: ["State how many orders were packed."] };
const submission = { content: "We packed 42 orders.", workerAddress: "worker" };
const ruling = {
  approved: true, confidence: 95, summary: "The report gives the count.",
  clauses: [{ index: 0, passed: true, status: "pass", evidence: "packed 42 orders", reason: "The count is 42." }],
};
const budgetMs = 65_000;

function verify(resilience: RunVerdictOptions["resilience"] = {}) {
  return runVerdict(rubric, submission, {
    provider: "gemini", fallbackModel: null, requireGrounding: true, threshold: 70,
    random: () => 0.5, resilience: { budgetMs, ...resilience },
  });
}

function stall({ config }: GenerateContentParameters) {
  const signal = config?.abortSignal;
  return new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

function expectSdkTimeout(timeout: number) {
  expect(GoogleGenAI).toHaveBeenCalled();
  for (const [options] of vi.mocked(GoogleGenAI).mock.calls) {
    expect(options?.httpOptions).toMatchObject({ timeout, retryOptions: { attempts: 1 } });
  }
}

describe("Gemini request deadlines", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    generateContent.mockImplementation(stall);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(GoogleGenAI).mockClear();
    generateContent.mockReset();
  });

  afterAll(() => vi.unstubAllEnvs());

  it("aborts a stalled request before retrying the same prompt and accepting a grounded ruling", async () => {
    generateContent.mockImplementationOnce(stall).mockResolvedValueOnce({ text: JSON.stringify(ruling) });
    const start = Date.now();
    const pending = verify();
    await vi.advanceTimersByTimeAsync(27_999);
    const first = generateContent.mock.calls[0][0];
    expect(first.contents).toContain(submission.content);
    expect(first.config).toMatchObject({ responseMimeType: "application/json", responseJsonSchema: expect.any(Object) });
    expect(first.config?.abortSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(first.config?.abortSignal?.aborted).toBe(true);
    expect(generateContent).toHaveBeenCalledOnce();

    await vi.runAllTimersAsync();
    const result = await pending;
    expect(Date.now() - start).toBeLessThanOrEqual(budgetMs);
    expect(generateContent).toHaveBeenCalledTimes(2);
    const retry = generateContent.mock.calls[1][0];
    expect(retry.config?.abortSignal).not.toBe(first.config?.abortSignal);
    expect(retry.config?.abortSignal?.aborted).toBe(false);
    expect(retry).toEqual({ ...first, config: { ...first.config, abortSignal: retry.config?.abortSignal } });
    expectSdkTimeout(28_000);
    expect(result).toMatchObject({ ...ruling, outcome: "approved", published: { metadata: { provider: "gemini" } } });
  });

  it("ends two stalls within the live budget without issuing a ruling", async () => {
    const start = Date.now();
    const pending = verify();
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(Date.now() - start).toBeLessThanOrEqual(budgetMs);
    expect(generateContent).toHaveBeenCalledTimes(2);
    for (const [request] of generateContent.mock.calls) expect(request.config?.abortSignal?.aborted).toBe(true);
    expect(result).toMatchObject({
      outcome: "needs_manual_review", holdKind: "operational", approved: false, confidence: 0, clauses: [],
    });
    expect(result.heldReason).toMatch(/did not answer in time/);
    expect(result.published.metadata).toBeUndefined();
  });

  it("applies a tighter attempt limit to both the SDK and the abort signal", async () => {
    const pending = verify({ attemptsPerRoute: 1, attemptTimeoutMs: 1_500 });
    await vi.advanceTimersByTimeAsync(1_499);
    expectSdkTimeout(1_500);
    const signal = generateContent.mock.calls[0][0].config?.abortSignal;
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(await pending).toMatchObject({ holdKind: "operational", approved: false });
    expect(generateContent).toHaveBeenCalledOnce();
  });
});
