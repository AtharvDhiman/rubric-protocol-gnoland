import { rpcOrigins } from "./server/rpc";
import { noticeId, type ActivityPreferences } from "./activity";
import { agentListing, type AgentListing } from "./agent-profile";
import { addressPattern, idPattern, matchesRubric, parseRubric, parseSubmission, transactionHash, type CircuitNetwork, type Stats, type Task, type TaskView } from "./circuit";
import { onyxV24Realm } from "./onyx-v24";
import { onyxV25Realm } from "./realm-release";
import type { getPassport } from "./server/passport";
import type { inspectEvidenceAvailability, PortableArchive } from "./server/replication";
import type { listNotifications, listTeams, recentVerificationRuns } from "./server/storage";
import { hashSubmissionHex, sha256Bytes, stableStringify, toHex } from "./hash";
import { parseBundle, verifyBundle, verifyChainReference, verifyReviewActivity, type ProofBundle } from "./proof";
import { checkJsonCriterion, criterionKind } from "./v2-evidence";
import { checkCsvCriterion } from "./artifact-data";
import { workflowSchema, projectSchema } from "./workflow";
import { quorumProfileSchema, quorumSchema, verifierAssessmentSchema } from "./quorum";

export type RubricVersion = "V1" | "V24" | "V25";
export type RubricClientOptions = { timeoutMs?: number; maxRetries?: number; version?: RubricVersion };
type Resource = "circuit" | "circuit/health" | "proof" | "workflows" | "passport" | "quorum" | "metrics" | "podium"
  | "agents" | "agents/jobs" | "activity" | "teams" | "session" | "verifiers" | "runs" | "proof-badge"
  | "risk" | "ai/providers" | "recommendations" | "evidence/manifests";
type RacePassport = NonNullable<Awaited<ReturnType<typeof getPassport>>>;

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
  readonly version: RubricVersion;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(
    origin: string,
    private readonly fetcher: typeof fetch = fetch,
    options: RubricClientOptions = {},
  ) {
    const url = new URL(origin);
    if (url.username || url.password) throw new Error("Use a credential-free origin.");
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
      throw new Error("Use HTTPS or the local validator application.");
    if (url.pathname !== "/" || url.search || url.hash) throw new Error("Use an application origin without a path.");
    this.origin = url.origin;
    this.version = options.version ?? "V1";
    if (!["V1", "V24", "V25"].includes(this.version)) throw new Error("Unsupported Rubric version.");
    this.timeoutMs = options.timeoutMs ?? 20_000;
    if (!Number.isSafeInteger(this.timeoutMs) || this.timeoutMs <= 0 || this.timeoutMs > 2_147_483_647)
      throw new Error("Use a positive timeout in milliseconds.");
    if (!Number.isSafeInteger(options.maxRetries ?? 2)) throw new Error("Invalid retry count.");
    this.maxRetries = Math.min(3, Math.max(0, options.maxRetries ?? 2));
  }

  private route(resource: Resource) {
    if (this.version !== "V1") return "/api/" + this.version.toLowerCase() + "/" + resource;
    return (resource === "proof" || resource.startsWith("circuit") ? "/api/" : "/api/v2/") + resource;
  }

  private checkRealm(net: Pick<CircuitNetwork, "chainId" | "realm"> | undefined) {
    const expected = this.version === "V25" ? onyxV25Realm : onyxV24Realm;
    if (this.version !== "V1" ? net?.chainId !== "onyx-1" || net.realm !== expected
      : net?.realm === onyxV24Realm || net?.realm === onyxV25Realm)
      throw new RubricSdkError("Response does not match the selected Rubric deployment.", 409, "REALM_MISMATCH");
  }

  private async readScoped<T>(resource: "circuit" | "workflows" | "quorum" | "metrics" | "session" | "verifiers", query = "") {
    const data = await this.request<T & { network: CircuitNetwork }>(this.route(resource) + (query ? "?" + query : ""));
    this.checkRealm(data.network);
    return data;
  }

  private async request<T>(path: string, init?: RequestInit) {
    // Never send a scoped request to the default deployment.
    if (this.version !== "V1" && !path.startsWith("/api/" + this.version.toLowerCase() + "/"))
      throw new RubricSdkError("This service has no " + this.version + " endpoint.", 501, "UNSUPPORTED_DEPLOYMENT");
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
    if (options.cursor !== undefined && (options.sort || !idPattern.test(options.cursor)))
      throw new Error("Use a valid cursor without sorting.");
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) if (value !== undefined) params.set(key, String(value));
    return this.readScoped<{
      ready: boolean;
      tasks: TaskView[];
      nextCursor?: string | null;
      realmStatus?: string;
    }>("circuit", params.toString());
  }

  getBounty(id: string) { return this.status(id); }

  async status(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    const data = await this.readScoped<{ ready: boolean; task: TaskView | null }>("circuit", "id=" + id);
    if (data.task !== null && data.task?.id !== id) throw new Error("Server returned a different bounty.");
    return data;
  }

  async getCircuitHealth() {
    const data = await this.request<{
      network: string; realm: string; database: string; realmStatus: string; awaitingApproval: boolean;
      callable: boolean; verifierConfigured: boolean; geminiConfigured: boolean;
    }>(this.route("circuit/health"));
    this.checkRealm({ chainId: data.network, realm: data.realm });
    return data;
  }

  searchProofs(query = "", cursor?: string) {
    const value = query.trim();
    const normalized = idPattern.test(value) || addressPattern.test(value) ? value : transactionHash(value);
    if ((value && !normalized) || (cursor !== undefined && !idPattern.test(cursor)))
      throw new Error("Use a bounty ID, wallet address or transaction hash and a valid cursor.");
    const params = new URLSearchParams({ ...(normalized ? { q: normalized } : {}), ...(cursor ? { cursor } : {}) });
    return this.request<{ tasks: Task[]; nextCursor: string | null }>(this.route("proof") + "?" + params);
  }

  proofBadgeURL(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    return this.origin + this.route("proof-badge") + "?id=" + id;
  }

  async proof(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    const data = await this.request<{ proof: unknown }>(this.route("proof") + "?id=" + id);
    const bundle = parseBundle(data.proof);
    if (!bundle || bundle.task.id !== id) throw new Error("Unrecognized proof bundle.");
    this.checkRealm(bundle.network);
    return { bundle, checks: verifyBundle(bundle), reviewActivity: verifyReviewActivity(bundle) };
  }

  async verifyProof(bundle: ProofBundle) {
    if (!idPattern.test(bundle.task.id)) throw new Error("Invalid bounty ID.");
    this.checkRealm(bundle.network);
    const data = await this.request<{ reference: unknown }>(this.route("proof") + "?verify=1&id=" + bundle.task.id);
    return verifyChainReference(bundle, data.reference);
  }

  async getVerifierQuorum(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    const data = await this.readScoped<{ quorum?: unknown; reports?: { assessment?: unknown }[] }>("quorum", "id=" + id);
    return {
      quorum: quorumSchema.nullish().parse(data.quorum) ?? null,
      assessments: (data.reports ?? []).flatMap(report => report.assessment == null ? [] : [verifierAssessmentSchema.parse(report.assessment)]),
    };
  }

  async getVerifierProfile(address: string) {
    if (!addressPattern.test(address)) throw new Error("Invalid verifier wallet.");
    const data = await this.readScoped<{ profile?: unknown }>("quorum", "wallet=" + address);
    return quorumProfileSchema.nullish().parse(data.profile) ?? null;
  }

  getVerifierJobs(address: string, cursor?: string) {
    if (!addressPattern.test(address) || cursor !== undefined && !idPattern.test(cursor))
      throw new Error("Invalid verifier address or cursor.");
    const query = new URLSearchParams({ wallet: address, jobs: "1", ...(cursor ? { cursor } : {}) });
    return this.readScoped<{ jobs?: { id: string; submission: string; rubric: string; voteUntil: number }[]; nextCursor?: string | null }>(
      "quorum", query.toString(),
    );
  }

  getProtocolStats() {
    return this.readScoped<{ ready: boolean; stats: Stats | null }>("circuit", "view=stats");
  }

  async getReputation(address: string) {
    if (!addressPattern.test(address)) throw new Error("Invalid Gno wallet address.");
    const data = await this.request<{
      activity: { paid: number; gnot: number; counterparties: number; posted: number; expired: number; reviews: number } | null;
    }>(this.route("proof") + "?q=" + address);
    return data.activity;
  }

  async getRacePassport(address: string) {
    if (!addressPattern.test(address)) throw new Error("Invalid Gno wallet address.");
    const data = await this.request<{ passport: RacePassport }>(this.route("passport") + "?wallet=" + address);
    this.checkRealm(data.passport);
    if (data.passport?.wallet !== address) throw new Error("Server returned a different passport.");
    return data;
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
    const data = await this.readScoped<{ workflow?: unknown; task?: Task }>("workflows", "id=" + id);
    if (data.task && data.task.id !== id) throw new Error("Server returned a different bounty.");
    return workflowSchema.nullable().parse(data.workflow ?? null);
  }

  async getMilestones(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid project ID.");
    const data = await this.readScoped<{ project?: unknown }>("workflows", "project=" + id);
    return projectSchema.nullable().parse(data.project ?? null);
  }

  // Publishing is idempotent and can be retried after a delayed confirmation.
  publish(id: string, input: string, receipt?: unknown) {
    const { content } = prepareAgentSubmission(id, input);
    const tx = transactionHash(receipt);
    if (receipt !== undefined && !tx) throw new Error("Invalid transaction hash.");
    return this.request<{ task: TaskView }>(this.route("circuit"), {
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
    return this.readScoped<{ version: string | null; verifiers: unknown[]; pendingAssignments: unknown[]; jobs: unknown[] }>(
      "verifiers", wallet ? "wallet=" + wallet : "",
    );
  }

  // Private reads use the browser's existing same-origin session. No wallet secrets are requested.
  getSession() {
    return this.readScoped<{ wallet: string | null; expires: number | null }>("session");
  }

  getActivity(after?: string) {
    if (after !== undefined && (!/^\d{13}\./.test(after) || !noticeId.test(after.slice(14))))
      throw new Error("Invalid activity cursor.");
    return this.request<Awaited<ReturnType<typeof listNotifications>> & { preferences: ActivityPreferences }>(
      this.route("activity") + (after ? "?after=" + encodeURIComponent(after) : ""),
    );
  }

  getTeams() {
    return this.request<{ teams: Awaited<ReturnType<typeof listTeams>> }>(this.route("teams"));
  }

  getVerificationRuns(id: string) {
    if (!idPattern.test(id)) throw new Error("Invalid bounty ID.");
    return this.request<{
      runs: Awaited<ReturnType<typeof recentVerificationRuns>>; queue: { status: string; detail: string } | null;
    }>(this.route("runs") + "?id=" + id);
  }

  async getAgentProfile(wallet: string) {
    if (!addressPattern.test(wallet)) throw new Error("Invalid agent wallet.");
    const data = await this.request<{ profile: unknown }>(this.route("agents") + "?wallet=" + wallet);
    const profile = agentListing.nullable().parse(data.profile);
    if (profile && profile.wallet !== wallet) throw new Error("Server returned a different agent.");
    return profile;
  }

  listAgents(options: { after?: string; category?: string; available?: boolean } = {}) {
    if (options.after !== undefined && !addressPattern.test(options.after)) throw new Error("Invalid agent cursor.");
    const query = new URLSearchParams();
    if (options.after) query.set("after", options.after);
    if (options.category) query.set("category", options.category);
    if (options.available !== undefined) query.set("available", String(options.available));
    return this.request<{ entries: AgentListing[]; next: string | null }>(this.route("agents") + "?" + query);
  }

  getRecommendations(options: { category?: string; q?: string } = {}) {
    const query = new URLSearchParams();
    if (options.category) query.set("category", options.category);
    if (options.q) query.set("q", options.q);
    return this.request<{ personalized: boolean; entries: {
      id: string; title: string; amount: number; deadline: number; category?: string; reasons: string[];
    }[] }>(this.route("recommendations") + "?" + query);
  }

  getAgentScheduler(wallet?: string) {
    if (wallet && !addressPattern.test(wallet)) throw new Error("Invalid agent wallet.");
    const qs = wallet ? "?wallet=" + wallet : "";
    return this.request<{ capabilities: string[]; matchedBounties: unknown[]; jobs: unknown[]; executions: unknown[]; performance: unknown[] }>(
      this.route("agents/jobs") + qs,
    );
  }

  getProviderHealth() {
    return this.request<{ providers: unknown[]; circuitBreakers: unknown[]; telemetry: unknown[] }>(this.route("ai/providers"));
  }

  getRiskAnalysis(options: { wallet?: string; types?: string[]; from?: string; to?: string } = {}) {
    if (options.wallet && !addressPattern.test(options.wallet)) throw new Error("Invalid wallet address.");
    const params = new URLSearchParams();
    if (options.wallet) params.set("wallet", options.wallet);
    if (options.types?.length) params.set("types", options.types.join(","));
    if (options.from) params.set("from", options.from);
    if (options.to) params.set("to", options.to);
    return this.request<{ coverage: unknown; graph: unknown; observations: unknown[]; policy: unknown }>(
      this.route("risk") + "?" + params.toString(),
    );
  }

  private manifestsURL(taskId: string) {
    if (!taskId.trim() || taskId.trim().length > 64) throw new Error("Invalid task identifier.");
    return this.route("evidence/manifests") + "?task=" + encodeURIComponent(taskId.trim());
  }

  async inspectManifestAvailability(taskId: string) {
    const status = await this.request<Awaited<ReturnType<typeof inspectEvidenceAvailability>>>(this.manifestsURL(taskId));
    if (status.taskId !== taskId.trim()) throw new Error("Server returned evidence for a different task.");
    return status;
  }

  async exportPortableArchive(taskId: string, publicOnly = false) {
    const archive = await this.request<PortableArchive>(
      this.manifestsURL(taskId) + "&export=1" + (publicOnly ? "&public=1" : ""),
    );
    // The checksum detects transport or storage damage. verifyProof checks chain commitments separately.
    const { version, entries, manifests } = archive;
    if (version !== 2 || archive.taskId !== taskId.trim() || !Array.isArray(entries) || !Array.isArray(manifests)
      || (publicOnly && (entries.length > 0 || manifests.some(m => m?.privacy !== "public")))
      || archive.archiveDigest !== toHex(sha256Bytes(stableStringify({ version, taskId: archive.taskId, entries, manifests }))))
      throw new Error("Evidence archive failed its integrity or visibility checks.");
    return archive;
  }

  getPodiumRankings(category?: string) {
    const qs = category ? "?category=" + encodeURIComponent(category) : "";
    return this.request<{ formulaVersion: string; entries: unknown[]; coverage: unknown }>(this.route("podium") + qs);
  }

  getTelemetryMetrics(days = 7, category?: string) {
    const params = new URLSearchParams({ days: String(days) });
    if (category) params.set("category", category);
    return this.readScoped<Record<string, unknown>>("metrics", params.toString());
  }
}
