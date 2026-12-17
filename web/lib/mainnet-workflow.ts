import { bech32 } from "@scure/base";
import {
  addressPattern, hashPattern, idPattern, mainnetBountyCap, matchesRubric, matchesSubmission,
  type CircuitNetwork, type RealmConfig, type Task,
} from "./circuit";
import { sha256Bytes, toHex, type Rubric } from "./hash";
import { creator } from "./mainnet-deployment.mjs";
import { standardBounty, validReviewArgs } from "./mainnet-review";
import { assertRouteNetwork } from "./realm-paths";
import type { VerifierQuorum } from "./quorum";
import type { MilestoneProject, Panel, Workflow } from "./workflow";

export type WorkflowState = {
  version: string | null; network: CircuitNetwork; config?: RealmConfig; now?: number;
  fundingError?: string; viewer?: string | null;
  task?: Task | null; workflow?: Workflow | null; panel?: Panel | null; project?: MilestoneProject;
  reviewer?: boolean; quorumCapability?: string | null; quorum?: VerifierQuorum | null;
  details?: {
    projectId?: string; unlocked: boolean; rubric: Rubric | null; submission: string | null;
    hold: string | null; dispute: string | null; commits: { wallet: string; digest: string }[];
  };
};
export type WorkflowCall = { caller: string; method: string; args: string[]; amount: number; reviewer?: string };

function account(value: string) {
  const decoded = typeof value === "string" && addressPattern.test(value) && bech32.decodeUnsafe(value);
  return !!decoded && decoded.prefix === "g" && decoded.words.length === 32;
}

function trustedTerms(config: RealmConfig) {
  return config.admin === creator && config.feeRecipient === creator && config.verifier !== creator &&
    config.feeBps === 200 && config.maxBounty === mainnetBountyCap && config.grace === 604800 &&
    config.panelCommitSeconds === 43200 && config.challengeWindow === 86400;
}

export function manualFundingError(config: RealmConfig) {
  if (config.paused) return "Mainnet deposits are paused on chain.";
  if (!trustedTerms(config)) return "Mainnet operator or escrow terms have changed. Funding is unavailable.";
}

export function workflowReviewer(state: WorkflowState, wallet: string) {
  const { config, task, workflow, quorum } = state;
  return !!(wallet && state.reviewer && config && task &&
    ![config.verifier, config.feeRecipient, task.poster, task.worker, task.proposedSigner].includes(wallet) &&
    !quorum?.members.includes(wallet) && !workflow?.shares.some(part => part.wallet === wallet));
}

// Only manual, non-challenge workflows or a registered verifier quorum have
// a decision path independent of the standard-only automated mainnet signer.
export function mainnetFundingPlan(call: WorkflowCall, config: RealmConfig, now: number) {
  const { method, caller, amount, args, reviewer } = call;
  const [id, rubric, deadline, bounty, mode, count, until, reasons, allocation] = args;
  const independent = (wallet: string) => account(wallet) &&
    ![config.admin, caller, config.feeRecipient, config.verifier].includes(wallet);
  if (!trustedTerms(config) || config.paused || !Number.isFinite(now) || !account(caller) || caller === config.verifier ||
      !reviewer || !independent(reviewer) || !Number.isSafeInteger(amount) || amount < 1 || amount > config.maxBounty ||
      !idPattern.test(id) || !args.every(arg => typeof arg === "string")) return null;
  const validRow = (hash: string, end: string, value: string) => hashPattern.test(hash) && /^\d{10}$/.test(end) &&
    Number(end) > now && Number(end) <= now + 30 * 86400 && /^[1-9]\d{0,5}$/.test(value) && Number(value) <= amount;
  const taskIds: string[] = [];
  let members: string[] = [];
  if (method === "SealProject") {
    if (args.length !== 4 || !["true","false"].includes(deadline) || bounty !== "false" || rubric.length > 800) return null;
    const rows = rubric.split(",");
    if (rows.length < 2 || rows.length > 6) return null;
    let last = 0, total = 0;
    for (const row of rows) {
      const [child, hash, end, value, extra] = row.split(":");
      if (extra !== undefined || !idPattern.test(child) || child === id || taskIds.includes(child) ||
          !validRow(hash, end, value) || deadline === "true" && Number(end) <= last) return null;
      taskIds.push(child);
      last = Number(end);
      total += Number(value);
    }
    if (total !== amount) return null;
    return { taskIds, project: id, members };
  }
  if (!validRow(rubric, deadline, bounty) || bounty !== String(amount)) return null;
  taskIds.push(id);
  if (method === "SealWithQuorum") {
    if (args.length !== 7 || !["2", "3"].includes(count) || !["21600", "86400", "172800"].includes(until)) return null;
    members = mode.split(",");
    if (members.length !== 3 || new Set(members).size !== 3 ||
        members.some(wallet => !independent(wallet) || wallet === reviewer)) return null;
  } else if (method === "SealWorkflow") {
    if (args.length !== 9 || !["open", "selection", "team", "invitation"].includes(mode) || !/^[0-3]$/.test(count)) return null;
    if (count === "0" ? until !== "0" || reasons !== "" :
      !/^\d{10}$/.test(until) || Number(until) <= Number(deadline) || Number(until) > Number(deadline) + config.grace - 86400 ||
      !["both", "evidence", "requirements"].includes(reasons)) return null;
    if (mode === "team") {
      const team = new Set<string>();
      let total = 0;
      for (const part of allocation.split(",")) {
        const [wallet, share, extra] = part.split(":");
        if (extra !== undefined || !independent(wallet) || wallet === reviewer || team.has(wallet) ||
            !/^[1-9]\d{0,5}$/.test(share)) return null;
        team.add(wallet);
        total += Number(share);
      }
      if (team.size < 2 || team.size > 5 || total !== amount - Math.floor(amount * config.feeBps / 10000)) return null;
    } else if (allocation !== "") return null;
  } else return null;
  return { taskIds, members, project: undefined };
}

export function isWorkflowTask(state: WorkflowState) {
  return !!state.task && (!standardBounty(state.task) || !!state.details?.projectId);
}

// The contract remains authoritative. Recheck membership, timing and the
// commitments the signer saw before opening Adena. Never permit admin calls.
export function allowedWorkflowAction(call: WorkflowCall, state: WorkflowState) {
  const { args, method, caller } = call;
  const { task, workflow: w, panel, quorum, config, now, details } = state;
  assertRouteNetwork(state.network, false, false, true);
  if (call.amount !== 0 || !account(caller) || caller !== state.viewer || !config || !trustedTerms(config) ||
      !now || !Number.isFinite(now) || state.version !== "rubric-workflow-v1" || !details ||
      !task || !isWorkflowTask(state) || !idPattern.test(args[0]) || args[0] !== task.id ||
      !args.every(arg => typeof arg === "string") || task.amount > mainnetBountyCap || task.amount < 1 ||
      task.participation !== w?.mode || (task.panelSize || 0) !== (panel?.members.length || 0) ||
      task.quorumThreshold !== quorum?.threshold || task.revisionLimit !== w?.maxRevisions ||
      task.signer || task.verdictHash || task.decidedAt || task.method) return false;
  const [, a, b, c, d] = args;
  const open = task.status === "OPEN" && now < task.deadline;
  const poster = task.poster === caller;
  const reserved = !!w?.selected && w.reservedUntil > now;
  const team = !!w?.shares.length && w.shares.every(part => w.teamAccepted.includes(part.wallet));
  const pending = w?.revisions.at(-1)?.after === "";
  const reviewer = workflowReviewer(state, caller);
  const windowOpen = now < task.deadline + config.grace;
  const criteria = matchesRubric(task, details.rubric);
  const evidence = criteria && matchesSubmission(task, details.submission);
  const assignment = w?.mode === "selection" || w?.mode === "invitation";
  switch (method) {
    case "ApplyForBounty":
      return args.length === 2 && hashPattern.test(a) && open && criteria && !poster && caller !== config.verifier &&
        w?.mode === "selection" && w.applications.length < 20 && !w.applications.some(row => row.wallet === caller);
    case "CloseApplication":
      return args.length === 2 && account(a) && open && w?.mode === "selection" && (poster || caller === a) &&
        !(reserved && w.selected === a) && w.applications.some(row => row.wallet === a && row.status === "pending");
    case "AssignWorker":
      return args.length === 3 && assignment && open && poster && !reserved && account(a) &&
        a !== caller && a !== config.verifier && /^\d{10}$/.test(b) && Number(b) > now && Number(b) <= task.deadline &&
        (w.mode === "invitation" || w.applications.some(row => row.wallet === a && row.status === "pending"));
    case "AcceptAssignment":
      return args.length === 1 && assignment && open && criteria && reserved && !w.accepted && w.selected === caller;
    case "ReleaseAssignment":
      return args.length === 1 && assignment && open && !!w.selected && (caller === w.selected || poster && (!w.accepted || !reserved));
    case "SetTeamAcceptance":
      return args.length === 2 && open && w?.mode === "team" && w.shares.some(part => part.wallet === caller) &&
        a === String(!w.teamAccepted.includes(caller)) && (a === "false" || criteria);
    case "SubmitWork":
      return args.length === 2 && hashPattern.test(a) && open && !poster && criteria && details.unlocked &&
        caller !== config.verifier && !task.panelSize && !panel && (!task.challenge || !!quorum) &&
        !quorum?.members.includes(caller) && (!w || w.mode === "open" ||
          (w.mode === "team" ? team && w.shares[0]?.wallet === caller : reserved && w.accepted && w.selected === caller));
    case "RecordHold":
      return args.length === 3 && task.status === "SUBMITTED" && !task.challenge && !quorum && windowOpen &&
        reviewer && evidence && a === task.submissionHash && hashPattern.test(b);
    case "RequestRevision":
      return args.length === 4 && task.status === "HELD" && reviewer && !!w && !pending && evidence &&
        now < w.revisionUntil && w.revisions.length < w.maxRevisions && a === task.submissionHash && hashPattern.test(c) &&
        (b === "requirements" || b === "evidence") && (w.revisionReasons === "both" || b === w.revisionReasons);
    case "SubmitRevision":
      return args.length === 2 && hashPattern.test(a) && task.status === "HELD" && task.worker === caller && !!w &&
        pending && now < w.revisionUntil && a !== task.submissionHash && !w.revisions.some(row => row.before === a);
    case "RecordVerdict":
      return validReviewArgs(args) && a === task.submissionHash && evidence && reviewer && windowOpen &&
        ((task.status === "HELD" && (!pending || c === "false" && now >= w!.revisionUntil) &&
          (!!details.hold || !!w?.revisions.at(-1)?.after)) || (task.status === "DISPUTED" && !panel && !!details.dispute));
    case "OpenDispute":
      return args.length === 3 && task.status === "PROPOSED" && a === task.proposedHash && hashPattern.test(a) &&
        hashPattern.test(b) && now < (task.challengeUntil || 0) && (task.proposedApproved ? poster : caller === task.worker);
    case "FinalizeVerdict":
      return args.length === 2 && task.status === "PROPOSED" && a === task.proposedHash && hashPattern.test(a) &&
        !!task.challengeUntil && now >= task.challengeUntil;
    case "CommitPanelVote":
    case "RevealPanelVote": {
      if (task.status !== "DISPUTED" || panel?.status !== "DISPUTED" || !reviewer || !windowOpen ||
          !panel.commitUntil || now >= panel.revealUntil || !task.disputeHash || !task.proposedHash) return false;
      const seat = panel.members.find(part => part.wallet === caller);
      if (!seat || seat.revealed) return false;
      if (method === "CommitPanelVote") return args.length === 2 && !seat.committed && now < panel.commitUntil && hashPattern.test(a);
      if (args.length !== 4 || !seat.committed || now < panel.commitUntil || !["true","false"].includes(a) ||
          !hashPattern.test(b) || !idPattern.test(c)) return false;
      const digest = toHex(sha256Bytes(["rubric-panel-v1", state.network.realm, task.id, task.proposedHash,
        task.disputeHash, caller, a, b, c].join("|")));
      return details.commits.some(row => row.wallet === caller && row.digest === digest);
    }
    case "CastVerifierVote":
      return args.length === 5 && !!quorum && quorum.members.includes(caller) && now < quorum.voteUntil &&
        !quorum.votes.some(vote => vote.verifier === caller) && task.status === "SUBMITTED" && evidence &&
        a === task.submissionHash && hashPattern.test(b) && ["true","false"].includes(c) && /^(?:[7-9]\d|100)$/.test(d);
    case "ReferVerifierQuorum":
      return args.length === 1 && task.status === "SUBMITTED" && !!quorum?.referable && windowOpen;
    case "CancelBounty":
      return args.length === 1 && poster && open && !(w?.accepted && reserved) && !team;
    case "Reclaim":
      return args.length === 1 && poster && (task.status === "OPEN" ? now >= task.deadline :
        ["SUBMITTED","HELD","DISPUTED"].includes(task.status) && !windowOpen);
    default:
      return false;
  }
}
