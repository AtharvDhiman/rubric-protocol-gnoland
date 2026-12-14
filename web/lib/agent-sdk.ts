import { addressPattern, idPattern, parseSubmission, transactionHash, type CircuitNetwork, type Stats, type TaskView } from "./circuit";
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

export class RubricClient {
  readonly origin: string;

  constructor(
    origin: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const url = new URL(origin);
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
      throw new Error("Use HTTPS or the local validator application.");
    this.origin = url.origin;
  }

  private async request<T>(path: string, init?: RequestInit) {
    const response = await this.fetcher(this.origin + path, {
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      ...init,
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Rubric request failed.");
    return body as T;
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
    if (!bundle) throw new Error("Unrecognized proof bundle.");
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
    if (!ready || task?.status !== "OPEN" || !task.rubric?.clauses.length ||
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
    if (!ready || !["dev", "onyx-1"].includes(network.chainId) || task?.status !== "OPEN")
      throw new Error("This testnet bounty is unavailable for submission.");
    // The wallet adapter must obtain approval or enforce the caller's bounded policy.
    const receipt = await wallet.submit({ network, method: "SubmitWork", args, amount: 0 });
    return { id, content, hash: args[1], transactionHash: transactionHash(receipt) };
  }
}
