import { describe, expect, it } from "vitest";
import { executionMatches, preparedContentMatches, recentRuns, type AgentExecution } from "./agent-activity";

const step: AgentExecution = {
  id: "run-one", agent_wallet: "g1" + "q".repeat(38), task: "a".repeat(32), pipeline_id: "aa11",
  submission_hash: "b".repeat(64), step_name: "submission-adapter:prepare",
  status: "success", duration_ms: 2, created_at: 15, detail: "",
};
const task = { id: step.task, worker: step.agent_wallet, submissionHash: step.submission_hash };

describe("Agent Garage activity", () => {
  it("distinguishes matching evidence from a matching signer", () => {
    const other = { ...task, worker: "g1" + "x".repeat(38) };
    expect(preparedContentMatches(step, other)).toBe(true);
    expect(executionMatches(step, other)).toBe(false);
    expect(preparedContentMatches(step, { ...other, worker: "" })).toBe(false);
    expect(preparedContentMatches(step, { ...other, id: "f".repeat(32) })).toBe(false);
    expect(preparedContentMatches({ ...step, status: "skipped" }, other)).toBe(false);
  });

  it("shows one preparation per run, keeps skipped results, and omits incomplete runs", () => {
    const skipped = { ...step, id: "second", pipeline_id: "bb22", created_at: 38, status: "skipped", submission_hash: "" };
    expect(recentRuns([step, { ...step, step_name: "worker:analyze" }, skipped, step,
      { ...step, pipeline_id: "" }, { ...step, task: "../invalid" }])).toEqual([skipped, step]);
  });

  it("matches only the same prepared work, bounty and worker wallet", () => {
    expect(executionMatches(step, task)).toBe(true);
    expect(executionMatches({ ...step, step_name: "worker:analyze" }, task)).toBe(false);
    expect(executionMatches({ ...step, status: "skipped" }, task)).toBe(false);
    expect(executionMatches(step, { ...task, id: "f".repeat(32) })).toBe(false);
    expect(executionMatches(step, { ...task, worker: "g1" + "x".repeat(38) })).toBe(false);
    expect(executionMatches(step, { ...task, submissionHash: "f".repeat(64) })).toBe(false);
    expect(executionMatches({ ...step, submission_hash: "" }, { ...task, submissionHash: "" })).toBe(false);
  });
});
