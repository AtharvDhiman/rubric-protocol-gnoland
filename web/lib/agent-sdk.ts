import { rpcOrigins } from "./server/rpc";
import { addressPattern, idPattern, matchesRubric, parseRubric, parseSubmission, transactionHash, type CircuitNetwork, type Stats, type TaskView } from "./circuit";
import { hashSubmissionHex } from "./hash";
import { parseBundle, verifyBundle, verifyChainReference, verifyReviewActivity, type ProofBundle } from "./proof";
import { checkJsonCriterion, criterionKind } from "./v2-evidence";
import { checkCsvCriterion } from "./artifact-data";
import { workflowSchema, projectSchema } from "./workflow";
import { quorumSchema, verifierAssessmentSchema } from "./quorum";

export type AgentWallet = {
  submit(request: {
    network: CircuitNetwork;
    method: "SubmitWork";
    args: [string, string];
    amount: 0;
  }): Promise<unknown>;
};

export function prepareAgentSubmission(id: string, input: string) {
  if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
  const content = parseSubmission(input);
  if (!content) throw new Error("Provide a nonempty submission of at most 16,000 characters.");
  return { content, args: [id, hashSubmissionHex(content)] as [string, string] };
}

export class RubricSdkError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string = "RUBRIC_REQUEST_ERROR",
  ) {
    super(message);
    this.name = "RubricSdkError";
  }
}

export class RubricClient {
  readonly origin: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(
    origin: string,
    private readonly fetcher: typeof fetch = fetch,
    options: { timeoutMs?: number; maxRetries?: number } = {},
  ) {
    const url = new URL(origin);
    if (url.username || url.password) throw new Error("Use a credential-free origin.");
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
      throw new Error("Use HTTPS or the local validator application.");
    this.origin = url.origin;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.maxRetries = Math.min(3, Math.max(0, options.maxRetries ?? 2));
  }

  private async request<T>(path: string, init?: RequestInit) {
    const method = (init?.method ?? "GET").toUpperCase();
    const canRetry = method === "GET";
    let lastError: unknown;
    for (let attempt = 0; attempt <= (canRetry ? this.maxRetries : 0); attempt++) {
      try {
        const response = await this.fetcher(this.origin + path, {
          redirect: "error",
          signal: AbortSignal.timeout(this.timeoutMs),
          ...init,
        });
        const body = await response.json();
        if (!response.ok) {
          const err = new RubricSdkError(body.error || "Rubric request failed.", response.status);
          if (canRetry && [429, 502, 503, 504].includes(response.status) && attempt < this.maxRetries) {
            lastError = err;
            await new Promise((r) => setTimeout(r, 150 * 2 ** attempt));
            continue;
          }
          throw err;
        }
        return body as T;
      } catch (err) {
        lastError = err;
        if (err instanceof RubricSdkError) throw err;
        if (!canRetry || attempt >= this.maxRetries) throw err;
        await new Promise((r) => setTimeout(r, 150 * 2 ** attempt));
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Rubric request failed.");
  }

  discover(cursor?: string) {
    return this.listBounties({ status: "OPEN", cursor });
  }

  listBounties(options: {
    status?: TaskView["status"];
    cursor?: string;
    category?: string;
    q?: string;
    minimum?: number;
    due?: string;
    sort?: "reward" | "deadline";
  } = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) if (value) params.set(key, String(value));
    return this.request<{
      ready: boolean;
      network: CircuitNetwork;
      tasks: TaskView[];
      nextCursor?: string;
      realmStatus?: string;
    }>("/api/circuit?" + params);
  }

  getBounty(id: string) { return this.status(id); }

  status(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    return this.request<{ ready: boolean; network: CircuitNetwork; task: TaskView | null }>(
      "/api/circuit?id=" + id,
    );
  }

  async proof(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    const data = await this.request<{ proof: unknown }>("/api/proof?id=" + id);
    const bundle = parseBundle(data.proof);
    if (!bundle || bundle.task.id !== id) throw new Error("Unrecognized proof bundle.");
    return { bundle, checks: verifyBundle(bundle), reviewActivity: verifyReviewActivity(bundle) };
  }

  async verifyProof(bundle: ProofBundle) {
    if (!idPattern.test(bundle.task.id)) throw new Error("Invalid bounty ID.");
    const data = await this.request<{ reference: unknown }>("/api/proof?verify=1&id=" + bundle.task.id);
    return verifyChainReference(bundle, data.reference);
  }

  async getVerifierQuorum(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    const data = await this.request<{ quorum?: unknown; reports?: { assessment?: unknown }[] }>("/api/v2/quorum?id=" + id);
    return {
      quorum: quorumSchema.nullish().parse(data.quorum) ?? null,
      assessments: (data.reports ?? []).flatMap(report => report.assessment == null ? [] : [verifierAssessmentSchema.parse(report.assessment)]),
    };
  }

  getVerifierJobs(address: string, cursor?: string) {
    if (!addressPattern.test(address) || cursor !== undefined && !idPattern.test(cursor))
      throw new Error("Invalid verifier address or cursor.");
    const query = new URLSearchParams({ wallet: address, jobs: "1", ...(cursor ? { cursor } : {}) });
    return this.request<{ jobs?: { id: string; submission: string; rubric: string; voteUntil: number }[]; nextCursor?: string | null }>(
      "/api/v2/quorum?" + query,
    );
  }

  getProtocolStats() {
    return this.request<{ ready: boolean; network: CircuitNetwork; stats: Stats | null }>("/api/circuit?view=stats");
  }

  async getReputation(address: string) {
    if (!addressPattern.test(address)) throw new Error("Invalid Gno wallet address.");
    const data = await this.request<{
      activity: { paid: number; gnot: number; counterparties: number; posted: number; expired: number; reviews: number } | null;
    }>("/api/proof?q=" + address);
    return data.activity;
  }

  getRacePassport(address: string) {
    if (!addressPattern.test(address)) throw new Error("Invalid Gno wallet address.");
    return this.request<{ passport: {
      version: 1; wallet: string; chainId: string; realm: string;
      activity: { paid: number; gnot: number; counterparties: number; posted: number; expired: number; reviews: number };
      recent: { id: string; status: TaskView["status"]; amount: number; role: string }[];
    } }>("/api/v2/passport?wallet=" + address);
  }

  async getSettlementStatus(id: string) {
    const { task } = await this.status(id);
    return task ? { status: task.status, method: task.method, verdictHash: task.verdictHash } : null;
  }

  async prepareJsonTask(id: string, input: string) {
    return this.prepareBoundedTask("json", id, input);
  }

  async prepareCsvTask(id: string, input: string) {
    return this.prepareBoundedTask("csv", id, input);
  }

  async prepareDocumentationTask(id: string, input: string) {
    return this.prepareBoundedTask("literal", id, input);
  }

  private async prepareBoundedTask(adapter: "json" | "csv" | "literal", id: string, input: string) {
    const { task, ready } = await this.status(id);
    if (!ready || task?.id !== id || task.status !== "OPEN" || !task.rubric?.clauses.length ||
      !matchesRubric(task, parseRubric(task.rubric)) ||
      !task.rubric.clauses.every(clause => criterionKind(clause) === adapter))
      throw new Error(`The bounty does not expose an open ${adapter}-only rubric.`);
    const prepared = prepareAgentSubmission(id, input);
    const checks = task.rubric.clauses.map(clause => {
      if (adapter === "json") return checkJsonCriterion(clause, prepared.content);
      if (adapter === "csv") return checkCsvCriterion(clause, prepared.content);
      const text = clause.slice("Contains exact text: ".length).trim();
      const matched = Boolean(text) && prepared.content.includes(text.normalize("NFC"));
      return { status: matched ? "pass" : "fail", reason: matched ? "Sealed text found." : "Sealed text missing." };
    });
    if (checks.some(check => check.status !== "pass")) throw new Error("The draft did not satisfy every sealed condition.");
    return { ...prepared, checks };
  }

  async getWorkflow(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    const data = await this.request<{ workflow?: unknown }>("/api/v2/workflows?id=" + id);
    return workflowSchema.nullable().parse(data.workflow ?? null);
  }

  async getMilestones(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid project ID.");
    const data = await this.request<{ project?: unknown }>("/api/v2/workflows?project=" + id);
    return projectSchema.nullable().parse(data.project ?? null);
  }

  // Publishing is idempotent and can be retried after a delayed confirmation.
  publish(id: string, input: string, receipt?: unknown) {
    const { content } = prepareAgentSubmission(id, input);
    const tx = transactionHash(receipt);
    return this.request<{ task: TaskView }>("/api/circuit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "submission", id, value: content, tx }),
    });
  }

  async submit(id: string, input: string, wallet: AgentWallet) {
    const { args, content } = prepareAgentSubmission(id, input);
    const { ready, network, task } = await this.status(id);
    if (ready !== true || !["dev", "onyx-1"].includes(network.chainId) || task?.id !== id || task.status !== "OPEN" ||
      !matchesRubric(task, parseRubric(task.rubric)) || !/^gno\.land\/r\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/.test(network.realm))
      throw new Error("This testnet bounty is unavailable for submission.");
    rpcOrigins(network.chainId, network.rpc);
    // The wallet adapter must obtain approval or enforce the caller's bounded policy.
    const receipt = await wallet.submit({ network, method: "SubmitWork", args, amount: 0 });
    const tx = transactionHash(receipt);
    if (!tx) throw new Error("No valid transaction hash. Check the chain before retrying.");
    return { id, content, hash: args[1], transactionHash: tx };
  }

  getVerifierOverview(wallet?: string) {
    if (wallet && !addressPattern.test(wallet)) throw new Error("Invalid verifier wallet.");
    const qs = wallet ? "?wallet=" + wallet : "";
    return this.request<{ version: string | null; network: CircuitNetwork; verifiers: unknown[]; pendingAssignments: unknown[] }>(
      "/api/v2/verifiers" + qs,
    );
  }

  getAgentScheduler(wallet?: string) {
    if (wallet && !addressPattern.test(wallet)) throw new Error("Invalid agent wallet.");
    const qs = wallet ? "?wallet=" + wallet : "";
    return this.request<{ capabilities: string[]; matchedBounties: unknown[]; jobs: unknown[]; executions: unknown[]; performance: unknown[] }>(
      "/api/v2/agents/jobs" + qs,
    );
  }

  getProviderHealth() {
    return this.request<{ providers: unknown[]; circuitBreakers: unknown[]; telemetry: unknown[] }>("/api/v2/ai/providers");
  }

  getRiskAnalysis(options: { wallet?: string; types?: string[]; from?: string; to?: string } = {}) {
    if (options.wallet && !addressPattern.test(options.wallet)) throw new Error("Invalid wallet address.");
    const params = new URLSearchParams();
    if (options.wallet) params.set("wallet", options.wallet);
    if (options.types?.length) params.set("types", options.types.join(","));
    if (options.from) params.set("from", options.from);
    if (options.to) params.set("to", options.to);
    return this.request<{ coverage: unknown; graph: unknown; observations: unknown[]; policy: unknown }>(
      "/api/v2/risk?" + params.toString(),
    );
  }

  inspectManifestAvailability(taskId: string) {
    if (!taskId || taskId.length > 64) throw new Error("Invalid task identifier.");
    return this.request<unknown>("/api/v2/evidence/manifests?task=" + encodeURIComponent(taskId));
  }

  exportPortableArchive(taskId: string, publicOnly = false) {
    if (!taskId || taskId.length > 64) throw new Error("Invalid task identifier.");
    return this.request<unknown>(
      `/api/v2/evidence/manifests?task=${encodeURIComponent(taskId)}&export=1${publicOnly ? "&public=1" : ""}`,
    );
  }

  getPodiumRankings(category?: string) {
    const qs = category ? "?category=" + encodeURIComponent(category) : "";
    return this.request<{ formulaVersion: string; entries: unknown[]; coverage: unknown }>("/api/v2/podium" + qs);
  }

  getTelemetryMetrics(days = 7, category?: string) {
    const params = new URLSearchParams({ days: String(days) });
    if (category) params.set("category", category);
    return this.request<unknown>("/api/v2/metrics?" + params.toString());
  }
}
