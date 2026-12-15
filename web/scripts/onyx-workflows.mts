// From web/ run npm run verify:onyx -- --refresh-workflows. Local exports
// provide lookup hints only. Publish no keys, raw evidence or private notes.
import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { idPattern, parseRubric, type Receipt } from "../lib/circuit";
import type { OnyxProof, OnyxReceipt } from "../lib/onyx-proofs";
import { onyxWorkflows } from "../lib/onyx-workflows";
import { onyxV24Realm } from "../lib/onyx-v24";
import { parseBundle, verifyChainReference, type ProofBundle } from "../lib/proof";
import { getMilestones, getPanel, getSettings, getTask, getVerifierQuorum, getWorkflow } from "../lib/server/chain";
import { eventRecords, matchesProofEvent } from "../lib/server/receipts";
import { onyxRPC } from "../lib/server/rpc";
import { matchSettlement, type ChainEvent } from "../lib/server/settlement";

type ReadTx = (row: OnyxReceipt) => Promise<{ events: ChainEvent[]; time: number }>;
const participation = new Set(["SetTeamAcceptance", "ApplyForBounty", "AssignWorker", "AcceptAssignment"]);
const escrow = "g1ggyghz4a858lmrjr30m7227z98wu6djxmxd7wl";
const source = new URL("../../.local/live-v24-checks/", import.meta.url);

function decision({ task, evidence, quorum }: ProofBundle) {
  if (task.method === "cancel") return "Cancelled before submission";
  if (task.method === "human" && quorum && task.disputeHash)
    return quorum.votes.length + " verifier votes → Dispute → Reviewer";
  if (task.method === "human") return "Reviewer";
  if (task.method === "panel") return "Review panel";
  if (task.method === "quorum") return "Verifier quorum";
  const verdict = evidence.verdict as { metadata?: { provider?: string }; model?: string } | null;
  if (verdict?.metadata?.provider === "deterministic") return "Rule checks";
  if (verdict?.metadata?.provider === "gemini" || verdict?.model?.startsWith("gemini-")) return "Gemini";
  return "Verifier";
}

export async function auditWorkflow(
  bundle: ProofBundle, hints: OnyxReceipt[], read: ReadTx, projectId?: string,
): Promise<OnyxProof> {
  // Never derive the endpoint or realm from a downloaded proof or local file.
  Object.assign(process.env, { RUBRIC_CHAIN_ID: "onyx-1", RUBRIC_REALM: onyxV24Realm, RUBRIC_RPC: onyxRPC });
  const { id } = bundle.task;
  assert.ok(!projectId || idPattern.test(projectId));
  const [task, settings, project] = await Promise.all([getTask(id), getSettings(), projectId && getMilestones(projectId)]);
  assert.ok(task && task.id === id);
  const { amount, method, status } = task;
  const panel = task.panelSize ? await getPanel(id) : undefined;
  if (task.panelSize) assert.ok(panel && panel.status === status && panel.members.length === task.panelSize);
  assert.ok(status === "SETTLED" || status === "REFUNDED");
  assert.ok(method === "ai" || method === "human" || method === "panel" || method === "quorum" || method === "cancel");
  if (method === "cancel") {
    assert.equal(status, "REFUNDED");
    assert.ok(!task.worker && !task.submissionHash && !task.verdictHash && !task.signer);
    if (panel) {
      assert.ok(panel.members.every(m => !m.committed && !m.revealed));
    }
  }
  const workflow = task.participation ? await getWorkflow(id) : undefined;
  const quorum = task.quorumThreshold ? await getVerifierQuorum(id) : undefined;
  const net = { chainId: "onyx-1", realm: onyxV24Realm };
  const { feeBps } = settings;
  const stage = project ? project.milestones.findIndex(m => m.id === id) + 1 : 0;
  if (projectId) {
    assert.ok(project && project.milestones.length === 2 && stage > 0);
    assert.deepEqual(project.milestones[stage - 1], task);
    assert.equal(project.total, project.milestones.reduce((sum, m) => sum + m.amount, 0));
  }

  const receipts: OnyxReceipt[] = [];
  const confirmed: (Receipt & { transfersMatch?: boolean })[] = [];
  const unique = [...new Map(hints.map(r => [r.hash, r])).values()].sort((a, b) => a.height - b.height);
  for (const row of unique) {
    const { hash, height } = row;
    const { events, time } = await read(row);
    const start = receipts.length;
    const records = eventRecords({ ResponseBase: { Error: null, Events: events } }, net.realm);
    for (const record of records) {
      const current = { ...record, hash, height, time };
      if (!matchesProofEvent(task, current, workflow, quorum, panel)) continue;
      if (record.method === "Seal") {
        if (project) {
          assert.deepEqual(records.filter(r => r.method === "Seal").map(r => [r.task, r.commitment]),
            project.milestones.map(m => [m.id, m.rubricHash]));
        }
        assert.deepEqual(events.filter(e => e["@type"] === "/bank.TransferEvent"), [
          { "@type": "/bank.TransferEvent", from: task.poster, to: escrow, coins: (project ? project.total : amount) + "ugnot" },
        ]);
      }
      const transfersMatch = matchSettlement(net, task, feeBps, record.method, events);
      confirmed.push({ ...current, transfersMatch });
      receipts.push({ method: record.method, height, hash });
    }
    // Workflow participation events are public, but outside the portable
    // certificate. Check the selected worker and recipients independently.
    for (const event of events) {
      if (event["@type"] !== "/tm.Event" || event.pkg_path !== net.realm || !event.type || !participation.has(event.type)) continue;
      const attrs = Object.fromEntries((event.attrs ?? []).map(a => [a.key, a.value]));
      if (attrs.id !== id) continue;
      if (event.type === "SetTeamAcceptance") {
        assert.ok(workflow?.teamAccepted.includes(attrs.wallet) && attrs.accepted === "true");
      } else if (event.type === "ApplyForBounty") {
        assert.ok(workflow?.applications.some(a => a.wallet === attrs.signer && a.proposal === attrs.proposal));
      } else assert.equal(attrs.worker, task.worker);
      receipts.push({ method: event.type, height, hash });
    }
    assert.ok(receipts.length > start, "No matching V24 event in " + hash);
  }
  const result = verifyChainReference({ ...bundle, receipts: confirmed }, {
    ...net, block: unique.at(-1)?.height, feeBps, task, receipts: confirmed, workflow, quorum, panel,
  });
  assert.ok(result.verified && result.transfersMatch, id + " " + JSON.stringify(result));
  if (method === "cancel") assert.deepEqual(receipts.map(r => r.method), ["Seal", "CancelBounty"]);
  const rubric = parseRubric(bundle.evidence.rubric);
  assert.ok(rubric);
  const prefix = stage ? "Stage " + stage + " of 2" : task.teamShares ? "Team split" :
    workflow?.revisions.length ? "Revised work" : workflow?.mode === "invitation" ? "Invitation" : "";
  const route = [prefix, decision(bundle)].filter(Boolean).join(" · ");
  return {
    id, version: "V24", title: rubric.title.replace(/^Onyx V24 QA · /, ""), method, status, amount, feeBps,
    ...(method === "cancel" && task.panelSize ? {
      reviewNote: "The creator cancelled this bounty before any work was submitted. No panel member voted. The full escrow returned to the creator with no protocol fee.",
    } : {}),
    workflow: { route, ...(projectId ? { projectId } : {}), ...(task.teamShares ? { shares: task.teamShares } : {}) },
    receipts,
  };
}

export async function refreshWorkflows(read: ReadTx) {
  const files = await readdir(source);
  const json = async (file: string) => JSON.parse(await readFile(new URL(file, source), "utf8"));
  const ids: Record<string, string> = await json("ids.json");
  const extra = new Map<string, OnyxReceipt[]>();
  for (const file of files.filter(name => /^op-[\w-]+\.json$/.test(name))) {
    const { op, tx, height } = await json(file);
    if (!participation.has(op.method)) continue;
    const [id] = op.args;
    extra.set(id, [...(extra.get(id) ?? []), { method: op.method, height, hash: tx }]);
  }
  // Early proof exports omitted the hold once the worker resubmitted.
  const hold = { method: "RecordHold", height: 1869568, hash: "ba0841a1d2fd5ed701a53226120c3a32d663b3886f3c19e3cfc6db108e9499e1" };
  const rows: OnyxProof[] = [];
  for (const key of ["stage1", "stage2", "team", "assign", "vote", "invite", "panel", "ai"]) {
    const id = ids[key];
    if (!id || !idPattern.test(id) || !files.includes("proof-" + id + ".json")) continue;
    const bundle = parseBundle(await json("proof-" + id + ".json"));
    assert.ok(bundle && bundle.task.id === id);
    if (!["SETTLED", "REFUNDED"].includes(bundle.task.status)) continue;
    const hints = [...bundle.receipts, ...(extra.get(id) ?? [])];
    if (id === "11726d524ac1e87ee4584a82267c95e6") hints.push(hold);
    const record = await auditWorkflow(bundle, hints, read, key.startsWith("stage") ? ids.project : undefined);
    rows.push(record);
    console.log("PASS", id, record.workflow?.route, record.receipts.length, "events");
  }
  assert.ok(rows.length && new Set(rows.map(p => p.id)).size === rows.length);
  assert.equal(rows.filter(p => p.workflow?.projectId).length, 2);
  // A missing optional local export must never delete or reorder archived public proofs.
  const appended = rows.filter(row => !onyxWorkflows.some(prior => prior.id === row.id));
  for (const prior of onyxWorkflows) {
    const latest = rows.find(p => p.id === prior.id);
    if (latest) assert.deepEqual(latest, prior, "Refusing to overwrite historical proof " + prior.id);
    else console.log("RETAINED", prior.id, "no new complete export");
  }
  const body = JSON.stringify([...onyxWorkflows, ...appended], null, 2);
  await writeFile(new URL("../lib/onyx-workflows.ts", import.meta.url),
    '// Generated by npm run verify:onyx -- --refresh-workflows. Only chain-checked public records.\n' +
    'import type { OnyxProof } from "./onyx-proofs";\n\nexport const onyxWorkflows: OnyxProof[] = ' + body + ";\n");
}
