import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import * as chain from "./chain";
import * as session from "./session";
import * as storage from "./storage";
import { RubricClient } from "../agent-sdk";
import { type Task } from "../circuit";
import { hashRubricHex, hashSubmissionHex, stableStringify } from "../hash";
import { quorumPolicy, type VerifierQuorum } from "../quorum";
import { dbFirst, dbRun, readEvidence, saveEvidence, withDbTransaction } from "./storage";
import {
  claimVerifierJob, enqueueAgentJob, listAgentExecutions, listEvidenceManifests, listGitHubSubscriptions,
  listVerifierJobs, releaseVerifierJob, saveEvidenceManifest, upsertGitHubSubscription,
} from "./storage-ops";
import { buildPortableEvidenceArchive, verifyAndImportEvidenceArchive } from "./replication";
import { POST as compare } from "@/app/api/v2/ai/providers/route";
import { POST as audit } from "@/app/api/v2/audit/route";
import { GET as exportEvidence, POST as importEvidence } from "@/app/api/v2/evidence/manifests/route";
import { POST as jobs } from "@/app/api/v2/agents/jobs/route";
import { POST as prepare } from "@/app/api/v2/verifiers/route";
import { POST as publish } from "@/app/api/v2/quorum/route";
import { isPublicIp } from "./remote-guard";

const wallet = "g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm";
const poster = "g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0";
const worker = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";
const id = randomUUID().replaceAll("-", "");
const rubric = { title: "Confirm delivery", category: "Code" as const, clauses: ["Contains exact text: signed delivery"] };
const work = "I confirm the signed delivery today.";
const task: Task = {
  id, poster, worker, signer: "", status: "SUBMITTED", deadline: 10_000, amount: 10,
  rubricHash: hashRubricHex(rubric), submissionHash: hashSubmissionHex(work),
  holdHash: "", verdictHash: "", decidedAt: 0, confidence: 0, method: "",
};
const key = "regression-" + id;
const origin = "http://localhost:3100";
function post(body: unknown) {
  return new Request(origin + "/api", { method: "POST", headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify(body) });
}
function signIn() {
  vi.spyOn(chain, "scope").mockReturnValue(key);
  vi.spyOn(chain, "chainTime").mockResolvedValue(100);
  return vi.spyOn(session, "currentWalletSession").mockResolvedValue({ wallet, expires_at: Date.now() + 60000 });
}
beforeAll(async () => {
  if (process.env.RUBRIC_TEST_POSTGRES !== "1") {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
    vi.stubEnv("RUBRIC_DB_PATH", ":memory:");
  }
  vi.stubEnv("RUBRIC_CHAIN_ID", "dev");
  vi.stubEnv("RUBRIC_REALM", "gno.land/r/demo/proofcircuit");
  vi.stubEnv("VERCEL", "0");
  vi.stubEnv("RUBRIC_ORIGIN", origin);
  await saveEvidence(key, id, "rubric", task.rubricHash, rubric);
  await saveEvidence(key, id, "submission", task.submissionHash, work);
});
afterEach(() => { vi.restoreAllMocks(); });

it("excludes private, restricted, ownerless and unpublished records from anonymous and unrelated exports", async () => {
  const session = signIn();
  vi.spyOn(chain, "getTask").mockResolvedValue(task);
  for (const [evidenceId, privacy] of [["legacy", "private"], ["private", "private"], ["only", "restricted"], ["open", "public"]] as const) {
    await saveEvidenceManifest(key, { task: id, kind: "text", sha256: task.submissionHash, evidenceType: "text",
      evidenceId, source: "", adapterVersion: "1", verificationPolicy: "1", privacy, availability: "database",
      ownerWallet: evidenceId === "legacy" ? undefined : worker, body: { evidenceId } });
  }
  const request = () => exportEvidence(new Request(origin + "/?export=1&task=" + id)).then(r => r.json());
  expect(await request()).toMatchObject({ entries: [], manifests: [{ evidenceId: "open" }] });
  session.mockResolvedValue(undefined);
  expect(await request()).toMatchObject({ entries: [], manifests: [{ evidenceId: "open" }] });
  session.mockResolvedValue({ wallet: worker, expires_at: Date.now() + 60000 });
  const result = await request();
  expect(result.entries).toHaveLength(2);
  expect(result.manifests).toHaveLength(3);
  expect(await listEvidenceManifests(key, id)).toHaveLength(1);
  expect((await importEvidence(post({ action: "import", archive: result }))).status).toBe(400);
  expect((await importEvidence(post({ action: "import", archive: result, publishPublic: true }))).status).toBe(200);
});

it("restores only matching commitments, even when the attacker recomputes the archive checksum", async () => {
  vi.spyOn(chain, "getTask").mockResolvedValue(task);
  await saveEvidence(key, id, "verdict", "e".repeat(64), { unconfirmed: true });
  const archive = await buildPortableEvidenceArchive(key, id);
  expect(archive.entries.map(e => e.kind)).toEqual(["rubric", "submission"]);
  const target = key + "-restored";
  expect(await verifyAndImportEvidenceArchive(target, archive, worker)).toMatchObject({ restoredEntries: 2 });
  expect(await verifyAndImportEvidenceArchive(target, archive, worker)).toMatchObject({ restoredEntries: 0 });
  const { entries, version, taskId, manifests } = archive;
  entries.find(e => e.kind === "submission")!.body = "different work";
  const archiveDigest = createHash("sha256").update(stableStringify({ entries, version, taskId, manifests })).digest("hex");
  await expect(verifyAndImportEvidenceArchive(target + "2", { ...archive, archiveDigest }, worker)).rejects.toThrow("commitment");
  expect(await readEvidence(target + "2", id, "rubric", task.rubricHash)).toBeNull();
});

it("isolates asynchronous rollback from concurrent writes", async () => {
  let begin!: () => void, finish!: () => void;
  const ready = new Promise<void>(resolve => { begin = resolve; });
  const pause = new Promise<void>(resolve => { finish = resolve; });
  const action = withDbTransaction(async tx => {
    await saveEvidence(key, id, "submission", "rollback", "aborted", tx.run);
    begin();
    await pause;
    throw new Error("rollback");
  });
  await ready;
  const independent = saveEvidence(key, id, "submission", "survives", "committed");
  await new Promise(resolve => setTimeout(resolve, 10));
  finish();
  await expect(action).rejects.toThrow("rollback");
  await independent;
  expect(await readEvidence(key, id, "submission", "rollback")).toBeNull();
  expect(await readEvidence(key, id, "submission", "survives")).toBe("committed");
});

it("keeps subscription edits and idempotency keys scoped to the authenticated publisher", async () => {
  const sub = { repository: "org/name", ownerWallet: wallet, trackIssues: true, trackPrs: true, trackWorkflows: false, active: true };
  expect(await upsertGitHubSubscription(key, sub)).toBe(1);
  expect(await upsertGitHubSubscription(key, { ...sub, ownerWallet: poster, active: false })).toBe(0);
  expect(await listGitHubSubscriptions(key)).toMatchObject([{ ownerWallet: wallet, active: true }]);
  const job = { task: id, capability: "documentation", deadlineAt: Date.now() + 60000, idempotencyKey: "shared" };
  const a = await enqueueAgentJob(key, { ...job, agentWallet: poster });
  const b = await enqueueAgentJob(key, { ...job, agentWallet: worker });
  expect(a).not.toBe(b);
});

it("accepts real 32-character IDs and records just one pipeline per valid lease", async () => {
  const login = signIn();
  const open = { ...task, status: "OPEN" as const, worker: "", submissionHash: "" };
  vi.spyOn(chain, "getTask").mockResolvedValue(open);
  const input = { task: id, capability: "documentation", action: "enqueue" };
  login.mockResolvedValueOnce(undefined);
  expect((await jobs(post(input))).status).toBe(401);
  login.mockResolvedValueOnce({ wallet: poster, expires_at: Date.now() + 60000 });
  expect((await jobs(post(input))).status).toBe(403);
  expect((await jobs(post({ ...input, task: id + id }))).status).toBe(400);
  expect((await jobs(post(input))).status).toBe(201);
  const { job } = await (await jobs(post({ action: "claim" }))).json();
  const run = { ...input, action: "execute", jobId: job.id, evidenceText: " " + work + " ", leaseToken: job.token };
  expect((await jobs(post({ ...run, leaseToken: randomUUID() }))).status).toBe(409);
  const replies = await Promise.all([jobs(post(run)), jobs(post(run))]);
  expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
  expect((await replies.find(r => r.ok)!.json()).pipeline.unsignedTx.args).toEqual([id, task.submissionHash]);
  expect(await listAgentExecutions(key, wallet)).toHaveLength(4);
});

it("keeps a prepared job claimed until the matching on-chain report exists", async () => {
  signIn();
  const quorum: VerifierQuorum = { members: [wallet], voteUntil: 1000, votes: [], threshold: 2, referable: false, challengeSeconds: 21600 };
  vi.spyOn(chain, "getTask").mockResolvedValue({ ...task, quorumThreshold: 2 });
  vi.spyOn(chain, "getVerifierQuorum").mockResolvedValue(quorum);
  vi.spyOn(chain, "quorumVersion").mockResolvedValue(quorumPolicy);
  vi.spyOn(chain, "getSettings").mockResolvedValue({ admin: poster, verifier: poster, feeRecipient: poster,
    feeBps: 200, grace: 3600, paused: false, maxBounty: 1000 });
  const lease = await claimVerifierJob(key, id, wallet);
  const input = { action: "prepare-vote", taskId: id, token: lease!.token };
  expect((await prepare(post({ ...input, token: randomUUID() }))).status).toBe(409);
  const response = await prepare(post(input));
  expect(response.status).toBe(200);
  const { assessment, digest } = await response.json();
  expect((await publish(post({ assessment }))).status).toBe(409);
  expect(await listVerifierJobs(key, wallet)).toMatchObject([{ status: "claimed" }]);
  quorum.votes.push({ verifier: wallet, evidence: digest, approved: assessment.approved, confidence: assessment.confidence });
  expect((await publish(post({ assessment }))).status).toBe(200);
  expect(await dbFirst("SELECT status,tx_hash FROM verifier_jobs WHERE scope=? AND task=?", key, id))
    .toMatchObject({ status: "completed", tx_hash: null });
  expect(await releaseVerifierJob(key, id, wallet, lease!.token)).toBe(0);
});

it("rejects expired verification leases and non-global IPv6 representations", async () => {
  const lease = await claimVerifierJob(key, id, poster);
  await dbRun("UPDATE verifier_jobs SET lease_until=1 WHERE scope=? AND verifier=?", key, poster);
  expect(await releaseVerifierJob(key, id, poster, lease!.token)).toBe(0);
  for (const ip of ["0:0:0:0:0:0:0:1", "::ffff:7f00:1", "2002:7f00:1::", "2001:0::1", "2606::1%eth0"])
    expect(isPublicIp(ip)).toBe(false);
  expect(isPublicIp("2606:4700:4700::1111")).toBe(true);
});

it("requires opt-in and a signed session before invoking a remote comparison", async () => {
  const send = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Must not call a model"));
  const login = signIn();
  const input = { title: rubric.title, clauses: rubric.clauses, submission: work, providers: ["gemini"] };
  expect((await compare(post(input))).status).toBe(400);
  login.mockResolvedValue(undefined);
  expect((await compare(post({ ...input, consent: true }))).status).toBe(401);
  expect(send).not.toHaveBeenCalled();
});

it("refers visual checks before spending provider quota for comparisons, private audits or votes", async () => {
  signIn();
  const quota = vi.spyOn(storage, "consumeDailyQuota").mockResolvedValue(false);
  const visual = { ...rubric, clauses: ["The screenshot shows a green checkmark."] };
  const current: Task = { ...task, id: randomUUID().replaceAll("-", ""), rubricHash: hashRubricHex(visual), quorumThreshold: 2 };
  await saveEvidence(key, current.id, "rubric", current.rubricHash, visual);
  await saveEvidence(key, current.id, "submission", current.submissionHash, work);
  vi.spyOn(chain, "getTask").mockResolvedValue(current);
  vi.spyOn(chain, "getVerifierQuorum").mockResolvedValue({
    members: [wallet], voteUntil: 1000, votes: [], threshold: 2, referable: false, challengeSeconds: 21600,
  });
  vi.spyOn(chain, "quorumVersion").mockResolvedValue(quorumPolicy);
  vi.spyOn(chain, "getSettings").mockResolvedValue({ admin: poster, verifier: poster, feeRecipient: poster,
    feeBps: 200, grace: 3600, paused: false, maxBounty: 1000 });
  const comparison = await compare(post({ bountyId: current.id, providers: ["gemini"], consent: true }));
  expect(await comparison.json()).toMatchObject({ report: { finalPolicyOutcome: "needs_manual_review" } });
  const draft = await audit(post({ id: current.id, content: work, consent: true }));
  const vote = await prepare(post({ action: "prepare-vote", taskId: current.id, consent: true }));
  for (const response of [draft, vote]) {
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ outcome: "needs_manual_review", error: expect.stringContaining("visual inspection") });
  }
  expect(quota).not.toHaveBeenCalled();
});

it("reports a mismatched RPC or explorer without making a network call", async () => {
  const send = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected network"));
  vi.stubEnv("RUBRIC_RPC", "https://rpc.gno.land");
  expect(await chain.realmStatus()).toBe("misconfigured");
  vi.stubEnv("RUBRIC_RPC", "http://127.0.0.1:26657");
  vi.stubEnv("RUBRIC_EXPLORER", "https://wrong.example");
  expect(await chain.realmStatus()).toBe("misconfigured");
  expect(send).not.toHaveBeenCalled();
});

it("prevents an SDK wallet prompt on mismatched task, rubric or RPC and rejects missing receipts", async () => {
  const net = { chainId: "dev", rpc: "http://127.0.0.1:26657", realm: "gno.land/r/demo/proofcircuit" };
  const open = { ...task, status: "OPEN", rubric };
  const submit = vi.fn().mockResolvedValue(null);
  for (const data of [
    { network: net, task: { ...open, id: "1".repeat(32) } },
    { network: net, task: { ...open, rubricHash: "f".repeat(64) } },
    { network: { ...net, rpc: "https://rpc.gno.land" }, task: open },
  ]) {
    const client = new RubricClient(origin, async () => Response.json({ ready: true, ...data }));
    await expect(client.submit(id, work, { submit })).rejects.toThrow();
  }
  expect(submit).not.toHaveBeenCalled();
  const client = new RubricClient(origin, async () => Response.json({ ready: true, network: net, task: open }));
  await expect(client.submit(id, work, { submit })).rejects.toThrow("transaction hash");
  expect(submit).toHaveBeenCalledTimes(1);
});
