import { addressPattern, hashPattern, idPattern, type Task } from "./circuit";

export type AgentExecution = {
  id: string; task: string; agent_wallet: string; pipeline_id: string; submission_hash: string;
  step_name: string; status: string; duration_ms: number; created_at: number; detail: string;
};

// Each run writes multiple steps. Only a successful prepare step has a submission to compare.
export function recentRuns(executions: AgentExecution[]) {
  const byRun = new Map<string, AgentExecution>();
  for (const step of executions) {
    if (!step.step_name.endsWith(":prepare") || !step.pipeline_id || !idPattern.test(step.task)
      || !addressPattern.test(step.agent_wallet)) continue;
    const key = [step.task, step.agent_wallet, step.pipeline_id].join("/");
    const current = byRun.get(key);
    if (!current || current.created_at < step.created_at) byRun.set(key, step);
  }
  return [...byRun.values()].sort((a, b) => b.created_at - a.created_at);
}

type SubmittedWork = Pick<Task, "id" | "worker" | "submissionHash">;

export function preparedContentMatches(step: AgentExecution, task: SubmittedWork) {
  return step.step_name.endsWith(":prepare") && step.status === "success" && hashPattern.test(step.submission_hash)
    && idPattern.test(step.task) && addressPattern.test(step.agent_wallet) && step.task === task.id
    && addressPattern.test(task.worker) && step.submission_hash === task.submissionHash;
}

export function executionMatches(step: AgentExecution, task: SubmittedWork) {
  return preparedContentMatches(step, task) && step.agent_wallet === task.worker;
}
