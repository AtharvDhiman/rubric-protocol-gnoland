import { after } from "next/server";
import * as z from "zod";
import {
  addressPattern,
  disputePurpose,
  idPattern,
  mainnetGasFee,
  matchesRubric,
  matchesSubmission,
  parseRubric,
  parseSubmission,
  toUgnot,
  type Task,
  type TaskView,
} from "@/lib/circuit";
import { verifyBundle, type ProofBundle } from "@/lib/proof";
import { hashVerdictHex } from "@/lib/hash";
import { mainnetReviewError, standardBounty } from "@/lib/mainnet-review";
import { freshMainnetReview, needsVerification, standardMainnetTask } from "@/lib/server/mainnet-review";
import { buildReviewedVerdict, challengeHash, decisionApproves, reviewHoldHash, validateDecision, validateReviewHoldReason } from "@/lib/review";
import {
  chainHead,
  realmStatus,
  type RealmState,
  chainTime,
  getPanel,
  getSettings,
  getStats,
  getTask,
  getVerifierQuorum,
  getWorkflow,
  isReviewer,
  network,
  scope,
  walletFunds,
} from "@/lib/server/chain";
import { fundingError, health, queue, selectTasks } from "@/lib/server/dashboard";
import { projectTask, warmTaskIndex, chainTaskCount } from "@/lib/server/task-index";
import { verifiedNote } from "@/lib/server/notes";
import { capture, confirmReceipts, matchesProofEvent } from "@/lib/server/receipts";
import {
  checkDatabase,
  enqueue,
  disputes,
  saveDispute,
  resetRetry,
  reviewActivity,
  indexAnalytics,
  taskPage,
  receiptsForTasks,
  putReceipt,
  heartbeat,
  receipts,
  holdNotes,
  saveNote,
  judgeAttempt,
  readEvidence,
  saveEvidence,
} from "@/lib/server/storage";
import { operator, verify } from "@/lib/server/verify";
import { judgeCutoff } from "@/lib/judge-resilience";
import { runMonitor } from "@/lib/server/monitor";
import { quorumHoldReason } from "@/lib/quorum";
import { verifierConfigured } from "@/lib/server/gnokey";
import { mutationError, throttle } from "@/lib/server/request-policy";
import { bindRealm, isMainnetScope } from "@/lib/server/realm-context";
import { mainnetBudget } from "@/lib/server/mainnet-budget";
import { readBoundedJson } from "@/lib/server/bounded-json";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, status: number) => reply({ error: message }, status);

async function evidenceStorageAvailable() {
  try {
    await checkDatabase();
    return true;
  } catch {
    return false;
  }
}

async function expand(task: Task): Promise<TaskView> {
  const key = scope();
  const net = network();
  const [rubric, submission, verdict, hold, attempt, proposal, disputeReason] = await Promise.all([
    readEvidence<TaskView["rubric"]>(key, task.id, "rubric", task.rubricHash),
    readEvidence<string>(key, task.id, "submission", task.submissionHash),
    readEvidence<NonNullable<TaskView["verdict"]>>(key, task.id, "verdict", task.verdictHash),
    readEvidence<string>(key, task.id, "hold", task.holdHash),
    task.status === "SUBMITTED" ? judgeAttempt(key, task.id) : undefined,
    task.proposedHash ? readEvidence<NonNullable<TaskView["verdict"]>>(key, task.id, "verdict", task.proposedHash) : null,
    task.disputeHash ? readEvidence<string>(key, task.id, "hold", task.disputeHash) : null,
  ]);
  return {
    ...task,
    rubric: matchesRubric(task, rubric) ? rubric : null,
    submission: matchesSubmission(task, submission) ? submission : null,
    verdict: verdict && hashVerdictHex(verdict) === task.verdictHash ? verdict : null,
    hold: hold && reviewHoldHash(hold) === task.holdHash ? hold
      : task.quorumThreshold && reviewHoldHash(quorumHoldReason) === task.holdHash ? quorumHoldReason : null,
    judgeNote: task.quorumThreshold && task.status === "SUBMITTED"
      ? "Awaiting independently signed verifier votes." : attempt?.note ?? null,
    proposal: proposal && hashVerdictHex(proposal) === task.proposedHash ? proposal : null,
    disputeReason: disputeReason && task.proposedHash &&
      challengeHash(net.chainId, net.realm, task.id, task.proposedHash, disputeReason) === task.disputeHash ? disputeReason : null,
  };
}

export async function GET(request: Request) {
  if (throttle(request,"circuit-read",150)) return error("Too many circuit requests.",429);
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const viewer = params.get("viewer");
  const funding = params.has("funding");
  if (funding && (params.get("funding") !== "1" || !params.has("funds") || !viewer))
    return error("Funding checks require a wallet address and funds query.", 400);
  const page = Number(params.get("page") ?? 0);
  const title = params.get("q")?.trim() ?? "";
  const min = params.get("minimum");
  const minimum = min ? toUgnot(min) : undefined;
  const due = params.get("due");
  const dueDate = due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? new Date(due + "T23:59:59Z") : undefined;
  const dueBefore = dueDate && Number.isFinite(dueDate.getTime()) && dueDate.toISOString().startsWith(due + "T")
    ? dueDate.getTime() / 1000 : undefined;
  const sort = params.get("sort");
  if ((id !== null && !idPattern.test(id)) || !Number.isSafeInteger(page) || page < 0 || page > 100_000)
    return error("Invalid query.", 400);
  if (title.length > 120 || (min && !/^\d{1,7}(\.\d{1,6})?$/.test(min)) ||
      (due && !Number.isFinite(dueBefore)) || (sort && sort !== "reward" && sort !== "deadline") ||
      (sort && params.has("cursor"))) return error("Invalid marketplace filters.", 400);
  const net = network();
  const offline = (status: RealmState) =>
    reply({
      serverTime: Date.now() / 1000,
      network: net,
      ready: false,
      awaitingApproval: status === "pending",
      realmStatus: status,
      tasks: [],
      task: null,
      stats: null,
      config: null,
      reviewer: false,
    });
  if (!net.realm) return offline("misconfigured");
  try {
    if (viewer && !addressPattern.test(viewer)) return error("Invalid address.", 400);
    const status = await realmStatus();
    if (status !== "active") {
      if (params.has("funds")) return error("The realm is not accepting transactions.",503);
      return offline(status);
    }
    if (params.has("funds") && viewer) {
      const mainnet = net.chainId === "gnoland-1";
      if (mainnet && !isMainnetScope()) return error("Use the dedicated mainnet route.", 403);
      const method = params.get("method");
      let review: { id: string; submission: string } | undefined;
      if (mainnet && method !== null) {
        if (!id || !["Seal","SubmitWork","Reclaim","RecordVerdict"].includes(method) || (method === "Seal") !== funding)
          return error("Invalid mainnet action.", 400);
        const [task, time, settings] = await Promise.all([getTask(id), chainTime(), getSettings()]);
        if (funding && task) return error("A bounty with this ID already exists.", 409);
        if (method === "RecordVerdict") {
          if (!task || task.id !== id || task.status !== "HELD" || params.get("submission") !== task.submissionHash)
            return error("Refresh the held submission before signing.", 409);
          if (!await isReviewer(viewer)) return error("An authorized reviewer is required.", 403);
          const [view, history, fresh] = await Promise.all([expand(task), receipts(scope(), id), freshMainnetReview(task)]);
          if (!fresh) return error("Refresh mainnet and check that this is a standard bounty.", 409);
          const reason = mainnetReviewError(view, viewer, {
            config: settings, reviewer: true, serverTime: Math.max(Date.now() / 1000, time), receipts: history,
          });
          if (reason) return error(reason, 409);
          review = { id, submission: task.submissionHash };
        }
        if (method === "SubmitWork" && (!task || task.status !== "OPEN" || task.poster === viewer ||
            time >= task.deadline || viewer === settings.verifier || task.quorumThreshold || task.panelSize ||
            task.challenge || task.revisionLimit || task.participation && task.participation !== "open"))
          return error("This mainnet bounty is not accepting standard submissions from this wallet.", 409);
        if (method === "Reclaim" && (!task || task.poster !== viewer ||
            !["OPEN","SUBMITTED","HELD","DISPUTED"].includes(task.status) ||
            time < task.deadline + (task.status === "OPEN" ? 0 : settings.grace)))
          return error("This wallet cannot reclaim this bounty yet.", 409);
      }
      if (!(await evidenceStorageAvailable()))
        return error("Bounty signing requires a writable evidence database.", 503);
      if (funding) {
        const reason = await fundingError(await getSettings(), "preflight");
        if (reason) return error(reason, 409);
      }
      const quote = await walletFunds(viewer);
      if (mainnet && quote.fee > mainnetGasFee) return error("Mainnet gas has exceeded the wallet estimate.", 409);
      return reply({ ...quote, chainId: net.chainId, realm: net.realm,
        ...(mainnet ? { fee: mainnetGasFee, viewer, funding, review } : {}) });
    }
    const [now, config, stats, detail, reviewer, funds] = await Promise.all([
      chainTime(),
      getSettings(),
      getStats(),
      id ? getTask(id) : null,
      viewer ? isReviewer(viewer) : false,
      viewer ? walletFunds(viewer).catch(() => null) : null,
    ]);
    if (!(await evidenceStorageAvailable())) return error("The evidence database is unavailable.", 503);
    if (id && !detail) return error("Task was not found in the realm.", 404);
    const view = params.get("view");
    const overview = view === "stats" || view === "monitor";
    if (!id && view !== "create") await warmTaskIndex();
    if (detail) await projectTask(detail);
    const isMine = view === "mine";
    const isReview = view === "review";
    const cursor = params.get("cursor");
    if (cursor && !idPattern.test(cursor)) return error("Invalid cursor.",400);
    const hide = id || view === "create" || (isMine && !viewer) || (isReview && !reviewer);
    const indexed = hide ? {tasks:[],total:0,more:false,nextCursor:null} : await taskPage(scope(), {
      status: params.get("status") || undefined,
      reviewQueue: isReview,
      title: title || undefined,
      minimum,
      dueBefore,
      sort: sort === "reward" || sort === "deadline" ? sort : undefined,
      category: params.get("category") || undefined,
      viewer: isMine ? viewer ?? undefined : undefined,
      role: params.get("role") || undefined,
      page, cursor: cursor ?? undefined,
    });
    const records = await Promise.all(indexed.tasks.map(expand));
    const [quorum, workflow, panel, history, standard] = await Promise.all([
      detail?.quorumThreshold ? getVerifierQuorum(detail.id) : null,
      detail?.revisionLimit ? getWorkflow(detail.id) : null,
      detail?.panelSize ? getPanel(detail.id) : null,
      detail ? receipts(scope(), detail.id) : isMine ? receiptsForTasks(scope(), records.map(t => t.id)) : [],
      isMainnetScope() && detail && standardBounty(detail) && ["OPEN", "HELD", "SUBMITTED"].includes(detail.status)
        ? standardMainnetTask(detail) : undefined,
    ]);
    const events = detail ? history.filter(r => matchesProofEvent(detail, r, workflow, quorum, panel)) : history;
    const activity = isMine && viewer ? selectTasks(records, new URLSearchParams("view=mine"), viewer, events,
      await reviewActivity(scope(),viewer)).activity : {};
    const [head, dashboard] = await Promise.all([chainHead(), overview ? health(config) : undefined]);
    return reply({
      serverTime: now,
      network: { ...net, rpc: head.rpc },
      ready: true,
      config,
      fundingError: await fundingError(config, dashboard),
      stats,
      reviewer,
      funds: isMainnetScope() && funds ? { ...funds, fee: Math.max(funds.fee, mainnetGasFee) } : funds,
      ...(isMainnetScope() ? { mainnetAttemptsLeft: (await mainnetBudget()).remaining } : {}),
      ...(standard === false ? { projectMilestone: true } : {}),
      task: detail ? await expand(detail) : null,
      ...(quorum ? { quorum } : {}),
      ...(panel ? { panel } : {}),
      ...indexed,
      tasks: records,
      activity,
      onChainTotal: chainTaskCount(stats),
      receipts: detail ? events : [],
      notes: detail ? await holdNotes(scope(), detail.id) : [],
      disputes: detail ? await disputes(scope(),detail.id) : [],
      ...(overview
        ? {
            analytics: await indexAnalytics(scope(), config.feeBps),
            health: dashboard,
            queue: await queue(),
          }
        : {}),
    });
  } catch {
    return error("The Gno.land realm or the evidence database is unavailable.", 503);
  }
}

const command = z.object({
  action: z.enum(["rubric", "submission", "review", "hold", "verify", "monitor", "note", "receipt", "recover", "dispute", "challenge", "retry"]),
  tx: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  id: z.string().regex(idPattern).optional(),
  address: z.string().regex(addressPattern).optional(),
  value: z.unknown().optional(),
});

export async function POST(request: Request) {
  const judgeDeadlineMs = judgeCutoff();
  if (network().chainId === "gnoland-1" && !isMainnetScope()) return error("Use the dedicated mainnet route.", 403);
  const policy = mutationError(request);
  if (policy) return error("Use an authorized JSON request.",policy);
  if (!operator(request) && throttle(request,"circuit-write",55)) return error("Too many evidence requests.",429);
  const body = await readBoundedJson(request, 130_000);
  if (!body.ok) return error("Invalid or oversized JSON.", body.status);
  const parsed = command.safeParse(body.value);
  if (!parsed.success) return error("Invalid request.", 400);
  const { action, id, address, value } = parsed.data;
  if (isMainnetScope() && !["rubric", "submission", "receipt", "recover", "review", "hold", "challenge"].includes(action))
    return error("This action is unavailable on the mainnet circuit.", 403);
  if ((["verify","monitor","retry"].includes(action)) && !operator(request))
    return error("Operator authorization required.", 401);
  if (action !== "monitor" && !id) return error("A task ID is required.", 400);
  try {
    if (action === "monitor") return reply(await runMonitor());
    if (action === "verify") return reply({ result: await verify(id!, judgeDeadlineMs) });
    if (action === "retry") {
      if (!await resetRetry(scope(),id!)) return error("No failed job is eligible for retry.",409);
      return reply({result:"Queued for the next verification cycle."});
    }
    const task = await getTask(id!);
    if (!task) return error("Wait for the task to be confirmed on Gno.land.", 409);
    if (task.id !== id) return error("The realm returned a different bounty.", 409);
    const key = scope();
    if (action === "note" || action === "dispute") {
      if (!address || task.status !== "HELD" || (await chainTime()) >= task.deadline + (await getSettings()).grace)
        return error("The independent review window is closed.",403);
      const isParty = task.poster === address || task.worker === address;
      if (action === "dispute" ? !isParty : isParty || !(await isReviewer(address)))
        return error(action === "dispute" ? "A party to this held bounty must sign." : "An authorized independent reviewer must sign.",403);
      const url = new URL(request.url);
      // Next may normalize loopback URLs to localhost. Adena signs the visible origin.
      const host = request.headers.get("host") ?? "";
      const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) && network().chainId === "dev";
      const origin = process.env.RUBRIC_ORIGIN || (local ? `${url.protocol}//${host}` : url.origin);
      const verified = verifiedNote(task, network(), origin, address, value, action === "dispute" ? disputePurpose : undefined);
      if (!verified) return error("Invalid or expired review signature.", 403);
      const saved = action === "dispute"
        ? await saveDispute(key,task.id,verified.nonce,verified.note)
        : await saveNote(key,task.id,verified.nonce,verified.note);
      if (!saved)
        return error("This signed note was already recorded.", 409);
    }
    if (action === "receipt" && !parsed.data.tx) return error("Missing transaction hash.", 400);
    if (action === "recover") {
      const evidence = z.object({rubric:z.unknown(),submission:z.unknown(),hold:z.unknown(),verdict:z.unknown(),
        assessment:z.unknown().optional(),proposal:z.unknown().optional(),dispute:z.unknown().optional()}).safeParse(value);
      if (!evidence.success) return error("Invalid evidence bundle.",400);
      const bundle: ProofBundle = {version:1,generatedAt:new Date().toISOString(),network:network(),task,
        feeBps:0,evidence:evidence.data,receipts:[]};
      const checks = verifyBundle(bundle);
      if (checks.some(check=>check.status==="mismatch")) return error("Evidence does not match the live commitments.",409);
      for (const check of checks.filter(item=>item.status==="matching")) {
        const kind = check.field === "assessment" || check.field === "proposal" ? "verdict" :
          check.field === "dispute" ? "hold" : check.field;
        const content = evidence.data[check.field];
        await saveEvidence(key, task.id, kind, check.digest, kind === "rubric" ? parseRubric(content)
          : kind === "submission" ? parseSubmission(content) : content);
        if (check.field==="submission" && await needsVerification(task)) await enqueue(key,task.id);
      }
    }
    if (action === "rubric") {
      const rubric = parseRubric(value);
      if (!matchesRubric(task, rubric)) return error("Criteria do not match the sealed hash.", 409);
      await saveEvidence(key, task.id, "rubric", task.rubricHash, rubric);
    }
    if (action === "challenge") {
      const reason = validateReviewHoldReason(value);
      const net = network();
      if (!reason || !task.disputeHash || !task.proposedHash ||
          challengeHash(net.chainId, net.realm, task.id, task.proposedHash, reason) !== task.disputeHash)
        return error("The reason does not match the on-chain dispute.", 409);
      await saveEvidence(key, task.id, "hold", task.disputeHash, reason);
    }
    if (action === "submission") {
      const submission = parseSubmission(value);
      if (!matchesSubmission(task, submission)) return error("Work does not match the committed hash.", 409);
      // Revisions remain with the reviewer. Replaying evidence after settlement
      // must not create a new verifier job or consume a provider request.
      const needsVerifier = await needsVerification(task);
      const saved = await saveEvidence(key, task.id, "submission", task.submissionHash, submission);
      if (needsVerifier) await enqueue(key, task.id);
      // The verifier handles visual referrals and deterministic checks without model credentials.
      if (needsVerifier && saved && process.env.VERCEL === "1" && verifierConfigured()) {
        after(bindRealm(async () => {
          try {
            const result = await verify(task.id, judgeDeadlineMs);
            await heartbeat(key, true, result);
          } catch {
            await heartbeat(key, false, "Verification could not complete. The monitor will retry.").catch(
              () => undefined,
            );
          }
        }));
      }
    }
    if (action === "hold" || action === "review") {
      // For a completed mainnet review, the realm's signed human verdict is
      // authoritative even if the reviewer has since lost their permission.
      const signedReview = isMainnetScope() && action === "review";
      if (!address || (!signedReview && !(await isReviewer(address))) || address === task.poster || address === task.worker ||
          task.teamShares?.some(part => part.wallet === address))
        return error("An independent reviewer is required.", 403);
      if (action === "hold") {
        const reason = typeof value === "string" ? value.trim() : "";
        if (!reason || reason.length > 600 || !task.holdHash || reviewHoldHash(reason) !== task.holdHash)
          return error("Hold does not match the signed commitment.", 409);
        await saveEvidence(key, task.id, "hold", task.holdHash, reason);
      } else {
        const rubric = (await expand(task)).rubric;
        if (!rubric || task.method !== "human" || task.signer !== address)
          return error("A confirmed human verdict is required.", 409);
        const result = validateDecision(value, rubric.clauses.length);
        if (!result.ok) return error(result.error, 400);
        const verdict = buildReviewedVerdict({
          decision: result.value,
          outcome: decisionApproves(result.value) ? "approved" : "rejected",
          reviewerAddress: address,
          rubricTitle: rubric.title,
          clauseCount: rubric.clauses.length,
        });
        if (hashVerdictHex(verdict) !== task.verdictHash)
          return error("Verdict does not match the signed commitment.", 409);
        if (signedReview) {
          const revised = !task.holdHash && !task.disputeHash && (task.revisionLimit ?? 0) > 0 &&
            (await getWorkflow(task.id))?.revisions.at(-1)?.after === task.submissionHash;
          if (task.status !== (verdict.approved ? "SETTLED" : "REFUNDED") || task.confidence !== verdict.confidence ||
              (!task.holdHash && !task.disputeHash && !revised) || !task.submissionHash || !task.worker)
            return error("The confirmed mainnet outcome does not match this review.", 409);
          if (parsed.data.tx) {
            const events = await confirmReceipts(task, parsed.data.tx, null, null, (await getSettings()).feeBps);
            const payment = events.find(row => row.method === "RecordVerdict" && row.transfersMatch === true);
            if (!payment) return error("Waiting for a matching mainnet payment receipt.", 409);
            await putReceipt(key, payment);
          }
        }
        await saveEvidence(key, task.id, "verdict", task.verdictHash, verdict);
      }
    }
    await projectTask(task, key);
    if (parsed.data.tx && !(isMainnetScope() && action === "review")) {
      const found = await capture(task, parsed.data.tx).catch(() => false);
      if (action === "receipt" && !found) return error("Transaction does not match this task.", 409);
    }
    return reply({ task: await expand(task) });
  } catch {
    if (action === "monitor")
      await heartbeat(scope(), false, "Monitor could not complete the cycle.").catch(() => undefined);
    return error("The Gno.land realm or the evidence database is unavailable.", 503);
  }
}
