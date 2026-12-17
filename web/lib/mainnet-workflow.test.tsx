import { bech32 } from "@scure/base";
import { renderToStaticMarkup as html } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowFunding } from "@/components/WorkflowFunding";
import { MainnetReviewerCheck, MainnetWorkflowControls } from "@/components/MainnetWorkflowControls";
import { SiteFooter } from "@/components/SiteFooter";
import { scopedHref } from "./public-demo";
import { callMainnetWorkflow, callRealm } from "./adena";
import { type RealmConfig, type Task } from "./circuit";
import { hashRubricHex, hashSubmissionHex, sha256Bytes, toHex } from "./hash";
import { creator } from "./mainnet-deployment.mjs";
import {
  allowedWorkflowAction, mainnetFundingPlan, manualFundingError, type WorkflowState, type WorkflowCall,
} from "./mainnet-workflow";
import { mainnetNetwork as network } from "./realm-paths";
import type { Workflow } from "./workflow";

vi.mock("next/navigation", () => ({ usePathname: () => "/mainnet/workflows" }));
const [poster, worker, reviewer, other, verifier, third] = [1, 2, 3, 4, 5, 6].map(n =>
  bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(n))));
const config: RealmConfig = { admin: creator, feeRecipient: creator, verifier, maxBounty: 100000, paused: false,
  feeBps: 200, grace: 604800, challengeWindow: 86400, panelCommitSeconds: 43200 };
const id = "a".repeat(32), projectId = "b".repeat(32), child = "c".repeat(32);
const now = Math.floor(Date.now() / 1000), deadline = now + 3600;
const rubric = { title: "Submit qualifying laps", clauses: ["Include three qualifying lap times."] };
const submission = "1:13, 1:14, 1:15";
const hash = hashRubricHex(rubric), work = hashSubmissionHex(submission);
const task: Task = { id, poster, worker: "", signer: "", status: "OPEN", amount: 100000, deadline, method: "",
  rubricHash: hash, submissionHash: "", holdHash: "", verdictHash: "", decidedAt: 0, confidence: 0,
  participation: "selection", revisionLimit: 1, panelSize: 0, challenge: false };
const workflow: Workflow = { mode: "selection", accepted: false, selected: "", reservedUntil: 0,
  applications: [], maxRevisions: 1, revisions: [], revisionUntil: deadline + 100, revisionReasons: "both",
  reviewUntil: deadline + 604800, shares: [], teamAccepted: [] };
const details = { rubric, submission: null, hold: null, dispute: null, unlocked: true, commits: [] };
const base: WorkflowState = { version: "rubric-workflow-v1", network, now, config, task, workflow, details };
const funds: WorkflowCall = { method: "SealWorkflow", caller: poster, reviewer, amount: 100000,
  args: [id, hash, String(deadline), "100000", "selection", "1", String(deadline + 100), "both", ""] };
const action = (state: WorkflowState, caller: string, method: string, ...args: string[]) =>
  allowedWorkflowAction({ method, caller, args: [id, ...args], amount: 0 }, { ...state, viewer: caller });
const submitted: WorkflowState = { ...base, reviewer: true, details: { ...details, submission },
  task: { ...task, worker, status: "SUBMITTED", submissionHash: work } };
const held: WorkflowState = { ...submitted, details: { ...details, submission, hold: "Need evidence" },
  task: { ...submitted.task!, status: "HELD", holdHash: hash } };

afterEach(() => vi.unstubAllGlobals());

describe("mainnet manual workflow admission", () => {
  it("keeps workflow deposits separate from generic calls, privileged methods and changed escrow terms", async () => {
    expect(manualFundingError(config)).toBeUndefined();
    expect(mainnetFundingPlan(funds, config, now)?.taskIds).toEqual([id]);
    for (const change of [{ amount: 0 }, { reviewer: poster }, { reviewer: verifier }, { reviewer: creator },
      { method: "SetOperators" }, { method: "SealWithPanel" }, { caller: verifier }, { args: [...funds.args, "extra"] }])
      expect(mainnetFundingPlan({ ...funds, ...change }, config, now)).toBeNull();
    for (const change of [{ paused: true }, { feeBps: 250 }, { panelCommitSeconds: 300 as const }, { admin: worker }])
      expect(mainnetFundingPlan(funds, { ...config, ...change }, now)).toBeNull();
    await expect(callRealm(network, poster, funds.method, funds.args, funds.amount, 22000)).rejects.toThrow(/unreviewed/);
    expect(action(base, poster, "SetLimits", "100000", "false")).toBe(false);
  });

  it("binds team shares, project totals, sequence and independent quorum members", () => {
    const plan = (method: string, args: string[]) => mainnetFundingPlan({ ...funds, method, args }, config, now);
    const team = [...funds.args.slice(0, 4), "team", "0", "0", ""];
    expect(plan("SealWorkflow", [...team, worker + ":60000," + other + ":38000"])).toBeTruthy();
    for (const share of [worker + ":38000", other + ":38001", reviewer + ":38000", other + ":0"])
      expect(plan("SealWorkflow", [...team, worker + ":60000," + share])).toBeNull();
    const row = [id, hash, deadline, 60000].join(":") + ",";
    const rows = row + [child, hash, deadline + 1, 40000].join(":");
    expect(plan("SealProject", [projectId, rows, "true", "false"])?.taskIds).toEqual([id, child]);
    for (const bad of [rows.replace(child, id), rows.replace("40000", "50000"),
      rows.replace(String(deadline + 1), String(deadline))])
      expect(plan("SealProject", [projectId, bad, "true", "false"])).toBeNull();
    expect(plan("SealProject", [projectId, rows, "true", "true"])).toBeNull();
    const quorum = (member: string) => [...funds.args.slice(0, 4), [worker, other, member].join(","), "2", "86400"];
    expect(plan("SealWithQuorum", quorum(third))?.members).toEqual([worker, other, third]);
    for (const member of [verifier, poster, worker, reviewer]) expect(plan("SealWithQuorum", quorum(member))).toBeNull();
  });

  it("offers milestones and reviewer requirements without unavailable automatic panel deposits", () => {
    expect(html(<MainnetReviewerCheck />)).toContain("Check reviewer access without connecting a wallet");
    const footer = html(<SiteFooter defaultV24={false} />);
    expect(footer).toContain('href="/mainnet/workflows"');
    expect(footer).not.toMatch(/mainnet\/(garage|teams|workbench|telemetry)/);
    expect(scopedHref("/mainnet", "/workflows")).toBe("/mainnet/workflows");
    const form = html(<WorkflowFunding wallet={poster} network={network} config={config} now={now} onFunded={vi.fn()} quorumAvailable />);
    expect(form).toContain("Authorized reviewer wallet");
    expect(form).toContain("Milestone project");
    expect(form).toContain("Team with exact payout splits");
    expect(form).toContain("independent verifier signatures");
    expect(form).not.toMatch(/value="panel"|name="challenge"|Onyx/);
    const view = (state: WorkflowState) => html(<MainnetWorkflowControls state={state} address={reviewer} busy={false} onAction={vi.fn()} />);
    expect(view(submitted)).toContain("Place on hold for review");
    expect(view(held)).toContain("Review and settle in Adena");
    expect(view({ ...held, reviewer: false })).not.toContain("Review and settle in Adena");
  });
});

describe("mainnet state transitions", () => {
  it("enforces assignments and locked milestones and prevents use against a standard escrow", () => {
    const applied = { ...base, workflow: { ...workflow, applications: [{ wallet: worker, proposal: work, status: "pending" as const }] } };
    expect(action(base, worker, "ApplyForBounty", work)).toBe(true);
    expect(action(applied, worker, "ApplyForBounty", work)).toBe(false);
    expect(action(applied, poster, "AssignWorker", worker, String(deadline))).toBe(true);
    expect(action(applied, poster, "AssignWorker", other, String(deadline))).toBe(false);
    const assigned = { ...applied, workflow: { ...applied.workflow, selected: worker, reservedUntil: deadline } };
    expect(action(assigned, worker, "AcceptAssignment")).toBe(true);
    expect(action(assigned, worker, "SubmitWork", work)).toBe(false);
    const accepted = { ...assigned, workflow: { ...assigned.workflow, accepted: true } };
    expect(action(accepted, worker, "SubmitWork", work)).toBe(true);
    expect(action(accepted, poster, "CancelBounty")).toBe(false);
    expect(action(accepted, poster, "ReleaseAssignment")).toBe(false);
    expect(action(accepted, worker, "ReleaseAssignment")).toBe(true);
    expect(action({ ...accepted, now: deadline }, poster, "Reclaim")).toBe(true);
    const plain = { ...base, workflow: null, task: { ...task, participation: undefined, revisionLimit: undefined } };
    expect(action(plain, worker, "SubmitWork", work)).toBe(false);
    for (const unlocked of [false, true])
      expect(action({ ...plain, details: { ...details, projectId, unlocked } }, worker, "SubmitWork", work)).toBe(unlocked);
  });

  it("checks team consent and prevents interested reviewers, stale work and reused revisions", () => {
    const shares = [{ wallet: worker, amount: 60000 }, { wallet: other, amount: 38000 }];
    const team: WorkflowState = { ...base, workflow: { ...workflow, mode: "team", shares, teamAccepted: [worker] },
      task: { ...task, participation: "team", teamShares: shares } };
    expect(action(team, other, "SetTeamAcceptance", "true")).toBe(true);
    expect(action(team, worker, "SubmitWork", work)).toBe(false);
    team.workflow!.teamAccepted.push(other);
    expect(action(team, other, "SubmitWork", work)).toBe(false);
    expect(action(team, worker, "SubmitWork", work)).toBe(true);
    expect(action(submitted, reviewer, "RecordHold", work, hash)).toBe(true);
    expect(action(held, reviewer, "RequestRevision", work, "evidence", hash)).toBe(true);
    expect(action(held, reviewer, "RecordVerdict", work, hash, "true", "100")).toBe(true);
    for (const caller of [worker, poster, creator, verifier])
      expect(action(held, caller, "RecordVerdict", work, hash, "true", "100")).toBe(false);
    const revision = { ...held, workflow: { ...workflow, revisions: [
      { before: work, after: "", reason: "evidence" as const, detail: hash, reviewer },
    ] } };
    expect(action(revision, worker, "SubmitRevision", work)).toBe(false);
    expect(action(revision, worker, "SubmitRevision", hash)).toBe(true);
    expect(action(revision, reviewer, "RecordVerdict", work, hash, "true", "100")).toBe(false);
    expect(action({ ...revision, now: workflow.revisionUntil }, reviewer, "RecordVerdict", work, hash, "false", "100")).toBe(true);
    expect(action(held, reviewer, "RecordVerdict", hash, hash, "true", "100")).toBe(false);
  });

  it("binds proposals, challenges, panel ballots and independent verifier votes to the right phase and participants", () => {
    const q: WorkflowState = { ...submitted, workflow: null,
      task: { ...submitted.task!, challenge: true, participation: undefined, revisionLimit: undefined, quorumThreshold: 2 },
      quorum: { members: [reviewer, third, other], threshold: 2, voteUntil: deadline, votes: [], challengeSeconds: 86400, referable: false } };
    expect(action(q, reviewer, "CastVerifierVote", work, hash, "true", "87")).toBe(true);
    expect(action(q, worker, "CastVerifierVote", work, hash, "true", "87")).toBe(false);
    expect(action(q, reviewer, "ReferVerifierQuorum")).toBe(false);
    const proposed: WorkflowState = { ...q, task: { ...q.task!, status: "PROPOSED", proposedApproved: true, proposedHash: hash, challengeUntil: deadline } };
    expect(action(proposed, poster, "OpenDispute", hash, work)).toBe(true);
    expect(action(proposed, worker, "OpenDispute", hash, work)).toBe(false);
    expect(action(proposed, other, "FinalizeVerdict", hash)).toBe(false);
    expect(action({ ...proposed, now: deadline }, other, "FinalizeVerdict", hash)).toBe(true);
    const digest = toHex(sha256Bytes(["rubric-panel-v1", network.realm, id, hash, work, reviewer, "true", work, child].join("|")));
    const dispute: WorkflowState = { ...proposed, quorum: null, details: { ...details, commits: [{ wallet: reviewer, digest }] },
      task: { ...proposed.task!, status: "DISPUTED", quorumThreshold: undefined, panelSize: 3, disputeHash: work },
      panel: { status: "DISPUTED", commitUntil: deadline, revealUntil: deadline + 150, quorum: 2,
        members: [reviewer, other, third].map(wallet => ({ wallet, committed: false, revealed: false })) } };
    expect(action(dispute, reviewer, "CommitPanelVote", digest)).toBe(true);
    dispute.panel!.members[0].committed = true;
    expect(action(dispute, reviewer, "RevealPanelVote", "true", work, child)).toBe(false);
    expect(action({ ...dispute, now: deadline }, reviewer, "RevealPanelVote", "false", work, child)).toBe(false);
    expect(action({ ...dispute, now: deadline }, reviewer, "RevealPanelVote", "true", work, child)).toBe(true);
  });
});

describe("mainnet Adena handoff", () => {
  it("requires consent, matching account, fresh terms, exact amount and storage cap without AI signing", async () => {
    const confirm = vi.fn(() => false);
    const adena = { GetAccount: vi.fn(async () => ({ status: "SUCCESS", data: { address: poster, chainId: network.chainId } })),
      DoContract: vi.fn(async () => ({ status: "SUCCESS", data: { hash: btoa("x".repeat(32)) } })) };
    const quote = { network, config, now, reviewer: true, call: funds, funds: { balance: 1122000, fee: 22000 } };
    const request = vi.fn(async () => Response.json(quote));
    vi.stubGlobal("window", { confirm, adena });
    vi.stubGlobal("fetch", request);
    await expect(callMainnetWorkflow(network, funds, base)).rejects.toThrow(/cancelled/);
    expect(request).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    for (const mismatched of [{ reviewer: false }, { call: { ...funds, amount: 1 } }, { now: now - 200 },
      { funds: { ...quote.funds, balance: 1121999 } }, { network: { ...network, chainId: "onyx-1" } }]) {
      request.mockResolvedValueOnce(Response.json({ ...quote, ...mismatched }));
      await expect(callMainnetWorkflow(network, funds, base)).rejects.toThrow();
    }
    adena.GetAccount.mockResolvedValueOnce({ status: "SUCCESS", data: { address: other, chainId: network.chainId } });
    await expect(callMainnetWorkflow(network, funds, base)).rejects.toThrow(/Reconnect/);
    expect(adena.DoContract).not.toHaveBeenCalled();
    await callMainnetWorkflow(network, funds, base);
    expect(adena.DoContract).toHaveBeenCalledExactlyOnceWith({
      messages: [{ type: "/vm.m_call", value: { caller: poster, func: funds.method, pkg_path: network.realm,
        args: funds.args, send: "100000ugnot", max_deposit: "1000000ugnot" } }],
      networkInfo: { chainId: network.chainId, rpcUrl: network.rpc },
    });
  });
});
