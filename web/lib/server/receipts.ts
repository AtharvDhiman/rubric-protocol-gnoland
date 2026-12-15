import { createHash } from "node:crypto";
import { addressPattern, hashPattern, idPattern, type Receipt, type Task } from "../circuit";
import { blockHeight, getPanel, getTask, getVerifierQuorum, getWorkflow, network, rpcRead, scope } from "./chain";
import { projectTask } from "./task-index";
import { receiptFloor } from "./realm-context";
import { matchSettlement, type ChainEvent } from "./settlement";
import { checkpoint, monitorState, putReceipt, receipts } from "./storage";
import type { Panel, Workflow } from "../workflow";
import type { VerifierQuorum } from "../quorum";

type Result = { ResponseBase?: { Error: unknown; Events?: ChainEvent[] | null } };
type Block = { block: { header: { chain_id: string; height: string; time: string }; data: { txs: string[] } } };

export function eventRecords(result: Result, realm: string) {
  const base = result.ResponseBase;
  if (!base || base.Error) return [];
  const records = (base.Events ?? []).flatMap((e) => {
    if (
      e["@type"] !== "/tm.Event" ||
      e.pkg_path !== realm ||
      !e.type || !e.attrs ||
      !["Seal", "SubmitWork", "RequestRevision", "SubmitRevision", "CastVerifierVote", "RecordHold", "ProposeVerdict",
        "OpenDispute", "CommitPanelVote", "RevealPanelVote", "RecordVerdict", "Reclaim", "CancelBounty"].includes(e.type)
    )
      return [];
    const attrs = Object.fromEntries(e.attrs.map(({ key, value }) => [key, value]));
    const commitment = e.type === "CommitPanelVote" ? attrs.commitment
      : e.type === "RevealPanelVote" ? attrs.evidence
      : e.type === "RequestRevision" ? attrs.reason
      : attrs.rubric ?? attrs.submission ?? attrs.reason ?? attrs.reasoning ?? "";
    if (
      !idPattern.test(attrs.id) ||
      (!["Reclaim", "CancelBounty"].includes(e.type) && !hashPattern.test(commitment)) ||
      (["RecordHold", "ProposeVerdict", "OpenDispute", "RequestRevision", "SubmitRevision", "CastVerifierVote",
        "CommitPanelVote", "RevealPanelVote"].includes(e.type) && !addressPattern.test(attrs.signer))
    )
      return [];
    return [{ task: attrs.id, method: e.type, signer: attrs.signer ?? "", commitment }];
  });
  // SubmitRevision also emits a compatibility SubmitWork. Preserve the original
  // submission slot when a catch-up batch contains both versions of the work.
  const revisions = new Set(records.filter(r => r.method === "SubmitRevision").map(r => r.task + r.commitment));
  return records.filter(r => r.method !== "SubmitWork" || !revisions.has(r.task + r.commitment));
}

export function matchesEvent(t: Task, r: Receipt) {
  if (r.task !== t.id) return false;
  switch (r.method) {
    case "Seal":
      return r.commitment === t.rubricHash;
    case "SubmitWork":
      return r.commitment === t.submissionHash;
    case "SubmitRevision":
      return r.commitment === t.submissionHash && r.signer === t.worker;
    case "RecordHold":
      return r.commitment === t.holdHash;
    case "RecordVerdict":
      return r.commitment === t.verdictHash;
    case "ProposeVerdict":
      return r.commitment === t.proposedHash && r.signer === t.proposedSigner;
    case "OpenDispute":
      return r.commitment === t.disputeHash && r.signer === t.challenger;
    case "CancelBounty":
      return t.method === "cancel";
    case "Reclaim":
      return t.method === "expiry";
    default:
      return false;
  }
}

export function matchesProofEvent(t: Task, r: Receipt, workflow?: Workflow | null, quorum?: VerifierQuorum | null, panel?: Panel | null) {
  if (r.method === "CommitPanelVote" || r.method === "RevealPanelVote") {
    // The realm publishes participation flags here. The digest itself is
    // authenticated when confirmReceipts re-reads the successful transaction.
    if (r.task !== t.id || !panel || panel.status !== t.status || t.panelSize !== panel.members.length ||
        !addressPattern.test(r.signer) || !hashPattern.test(r.commitment)) return false;
    const member = panel.members.find(m => m.wallet === r.signer);
    return Boolean(member?.committed && (r.method === "CommitPanelVote" || member.revealed));
  }
  if (r.method === "CastVerifierVote")
    return r.task === t.id && Boolean(quorum?.votes.some(vote => vote.verifier === r.signer && vote.evidence === r.commitment));
  if (r.task !== t.id || !workflow?.revisions.length) return matchesEvent(t, r);
  // A completed revision clears the live hold hash, but its original
  // RecordHold is still part of the task history and can be re-read by hash.
  if (r.method === "RecordHold" && !t.holdHash && workflow.revisions[0].after)
    return hashPattern.test(r.commitment) && addressPattern.test(r.signer);
  if (r.method === "RequestRevision")
    return workflow.revisions.some(entry => entry.detail === r.commitment && entry.reviewer === r.signer);
  if (r.method === "SubmitRevision")
    return r.signer === t.worker && workflow.revisions.some(entry => entry.after === r.commitment);
  if (r.method === "SubmitWork") return r.commitment === workflow.revisions[0].before;
  return matchesEvent(t, r);
}

type SettlementCheck = { task: Task; feeBps: number };
async function blockRecords(height: number, results: Result[], check?: SettlementCheck) {
  const net = network();
  const found = results.flatMap((result, index) =>
    eventRecords(result, net.realm).map((record) => ({ record, index })),
  );
  if (!found.length) return [];
  const { block } = await rpcRead<Block>("block?height=" + height);
  const time = Date.parse(block.header.time);
  if (block.header.chain_id !== net.chainId || Number(block.header.height) !== height || !Number.isFinite(time))
    throw new Error("Block identity mismatch.");
  return found.map(({ record, index }) => {
    const hash = createHash("sha256").update(Buffer.from(block.data.txs[index], "base64")).digest("hex");
    const transfersMatch = check && check.task.id === record.task
      ? matchSettlement(net, check.task, check.feeBps, record.method, results[index].ResponseBase?.Events ?? [])
      : undefined;
    return { ...record, hash, height, time, ...(transfersMatch === undefined ? {} : { transfersMatch }) };
  });
}

async function atHeight(height: number, check?: SettlementCheck) {
  const data = await rpcRead<{ height: string; results: { deliver_tx: Result[] | null } }>(
    "block_results?height=" + height,
  );
  if (Number(data.height) !== height) throw new Error("Result height mismatch.");
  return blockRecords(height, data.results.deliver_tx ?? [], check);
}

async function transactionBlock(hash: string, check?: SettlementCheck) {
  if (!hashPattern.test(hash)) return [];
  const tx = await rpcRead<{ height: string }>("tx?hash=0x" + hash);
  const height = Number(tx.height);
  if (!Number.isSafeInteger(height) || height < (receiptFloor() ?? 1)) return [];
  return atHeight(height, check);
}

// Wallet hashes serve only as lookup hints. Trust successful events from the configured realm.
export async function confirmReceipts(task: Task, hash: string, workflow?: Workflow | null, quorum?: VerifierQuorum | null,
  feeBps?: number, panel?: Panel | null) {
  const records = await transactionBlock(hash, feeBps === undefined ? undefined : { task, feeBps });
  return records.filter(r => r.hash === hash && matchesProofEvent(task, r, workflow, quorum, panel));
}

// A client may report only the transaction that reached quorum. Reuse its
// block and check a short range for earlier reveals without moving the indexer.
async function recoverPanelReveals(key: string, task: Task, panel: Panel, block: Receipt[], final: Receipt) {
  const missing = new Set(panel.members.filter(m => m.committed && m.revealed).map(m => m.wallet));
  for (const row of await receipts(key, task.id))
    if (row.method === "RevealPanelVote" && matchesProofEvent(task, row, null, null, panel)) missing.delete(row.signer);
  const floor = Math.max(receiptFloor() ?? 1, final.height - 8);
  const deadline = Date.now() + 12_000;
  for (let height = final.height; missing.size && height >= floor && Date.now() < deadline; height--) {
    const rows = height === final.height ? block.slice(0, block.indexOf(final)) : await atHeight(height);
    for (const row of rows) {
      if (row.method !== "RevealPanelVote" || !missing.has(row.signer) ||
          !matchesProofEvent(task, row, null, null, panel)) continue;
      await putReceipt(key, row);
      missing.delete(row.signer);
    }
  }
}

export async function capture(task: Task, hash: string, workflow?: Workflow | null) {
  const [plan, quorum, panel] = await Promise.all([
    workflow === undefined && (task.revisionLimit ?? 0) > 0 ? getWorkflow(task.id) : workflow,
    task.quorumThreshold ? getVerifierQuorum(task.id) : null,
    task.panelSize ? getPanel(task.id) : null,
  ]);
  const block = await transactionBlock(hash);
  const matching = block.filter(r => r.hash === hash && matchesProofEvent(task, r, plan, quorum, panel));
  const key = scope();
  await Promise.all(matching.map((r) => putReceipt(key, r)));
  if (matching.length) await projectTask(task, key);
  if (panel && task.method === "panel" && matching.some(r => r.method === "RecordVerdict")) {
    const final = matching.find(r => r.method === "RevealPanelVote" && r.signer === task.signer);
    // A pruned or unavailable prior block must not invalidate the confirmed
    // settlement. The normal indexer or a later explicit receipt can fill it in.
    if (final) await recoverPanelReveals(key, task, panel, block, final).catch(() => undefined);
  }
  return matching.length > 0;
}

type BlockHeaders = { block_metas: { header: { height: string; num_txs: string; chain_id: string } }[] };

async function indexWindow(first: number, last: number) {
  const { chainId } = network();
  const batch = await rpcRead<BlockHeaders>(`blockchain?minHeight=${first}&maxHeight=${last}`);
  const headers = batch.block_metas.map(meta => meta.header);
  const heights = new Set(headers.map(h => Number(h.height)));
  if (headers.length !== last - first + 1 || heights.size !== headers.length ||
      headers.some(h => h.chain_id !== chainId) ||
      [...heights].some(h => !Number.isSafeInteger(h) || h < first || h > last))
    throw new Error("Incomplete block metadata range.");
  const nonempty = headers.filter(h => {
    const count = Number(h.num_txs);
    if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid block transaction count.");
    return count > 0;
  });
  const events = [];
  for (let offset = 0; offset < nonempty.length; offset += 5) {
    events.push(...(await Promise.all(nonempty.slice(offset, offset+5).map(h => atHeight(Number(h.height))))).flat());
  }
  return events;
}

export async function indexBlocks(deadline = Infinity) {
  const key = scope();
  const latest = await blockHeight();
  const local = network().chainId === "dev";
  const floor = receiptFloor();
  const start = floor ?? Number(process.env.RUBRIC_FIRST_BLOCK ?? (local ? 1 : Math.max(1, latest - 20)));
  if (!Number.isSafeInteger(start) || start < 1) throw new Error("Invalid first block.");
  let lastIndexed = (await monitorState(key))?.height || start - 1;
  if (floor) lastIndexed = Math.max(lastIndexed, floor - 1);
  const max = Number(process.env.RUBRIC_INDEX_BLOCKS ?? (local ? 200 : 1800));
  if (!Number.isSafeInteger(max) || max < 20 || max > 4000) throw new Error("Invalid index batch.");
  const end = Math.min(latest, lastIndexed + max);
  const budgetEnds = Math.min(deadline, Date.now() + 42_000);
  for (let next = lastIndexed + 1; next <= end && Date.now() < budgetEnds; next += 120) {
    const last = Math.min(next + 119, end);
    const ranges = Array.from({ length: Math.ceil((last - next + 1) / 20) }, (_, i) => {
      const first = next + 20 * i;
      return indexWindow(first, Math.min(last, first + 19));
    });
    const events = (await Promise.all(ranges)).flat();
    await Promise.all(events.map(r => putReceipt(key, r)));
    for (const id of new Set(events.map(event => event.task))) {
      const task = await getTask(id);
      if (task) await projectTask(task,key);
    }
    await checkpoint(key,last);
    lastIndexed = last;
  }
  return { height: lastIndexed, remaining: Math.max(0, latest - lastIndexed) };
}
