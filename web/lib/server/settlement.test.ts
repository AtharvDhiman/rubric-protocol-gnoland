import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { bech32 } from "@scure/base";
import { describe, expect, it } from "vitest";
import { parseBundle, verifyChainReference } from "../proof";
import { onyxV24Realm } from "../onyx-v24";
import { mainnetNetwork } from "../realm-paths";
import { eventRecords, matchesProofEvent } from "./receipts";
import { matchSettlement, type ChainEvent } from "./settlement";
import type { Task } from "../circuit";

const realm = onyxV24Realm;
const network = { realm, chainId: "onyx-1" };
const escrow = "g1ggyghz4a858lmrjr30m7227z98wu6djxmxd7wl";
const proof = parseBundle(JSON.parse(readFileSync(new URL("../../../docs/local-proof-example.json", import.meta.url), "utf8")))!;
const { task } = proof;
const partner = "g1e7y5r0f6f5xsapgd0d4wkqgzs4630t969r4jv0";
const payment = (to: string, amount: number, from = escrow): ChainEvent =>
  ({ "@type": "/bank.TransferEvent", from, to, coins: amount + "ugnot" });
const event = (type: string, data: Record<string, string>): ChainEvent =>
  ({ "@type": "/tm.Event", pkg_path: realm, type, attrs: Object.entries(data).map(([key, value]) => ({ key, value })) });
const verdict = (t: Task) => event("RecordVerdict", { id: t.id, reasoning: t.verdictHash, outcome: t.status });
const match = (t: Task, payments: ChainEvent[]) => matchSettlement(network, t, 200, "RecordVerdict", [...payments, verdict(t)]);

describe("Mainnet settlement", () => {
  it("checks real-coin transfers from the exact deployed package and excludes Onyx upgrades", () => {
    const source = bech32.encode("g", bech32.toWords(
      createHash("sha256").update("pkgPath:" + mainnetNetwork.realm).digest().subarray(0, 20),
    ));
    for (const status of ["SETTLED", "REFUNDED"] as const) {
      const reviewed = { ...task, status, method: "human" as const };
      const events = [
        ...status === "SETTLED" ? [payment(task.worker, 980000, source), payment(task.signer, 20000, source)]
          : [payment(task.poster, task.amount, source)],
        { ...verdict(reviewed), pkg_path: mainnetNetwork.realm },
      ];
      expect(matchSettlement(mainnetNetwork, reviewed, 200, "RecordVerdict", events)).toBe(true);
      expect(matchSettlement(mainnetNetwork, reviewed, 200, "RecordVerdict", events.slice(1))).toBe(false);
      expect(matchSettlement({ ...mainnetNetwork, realm }, reviewed, 200, "RecordVerdict", events)).toBeUndefined();
    }
  });
});

describe("Onyx transfer checks", () => {
  it.each(["v24", "v25"])("accepts only the %s realm bank account for its own settlement", version => {
    const path = (v: string) => onyxV24Realm.replace(/v24$/, v);
    const bank = (v: string) => bech32.encode("g", bech32.toWords(
      createHash("sha256").update("pkgPath:" + path(v)).digest().subarray(0, 20),
    ));
    const other = version === "v25" ? "v24" : "v25";
    const net = { ...network, realm: path(version) };
    const matchInRealm = (source: string, eventPath = net.realm) =>
      matchSettlement(net, task, 200, "RecordVerdict", [
        payment(task.worker, 980000, source), payment(task.signer, 20000, source),
        { ...verdict(task), pkg_path: eventPath },
      ]);
    expect(matchInRealm(bank(version))).toBe(true);
    expect(matchInRealm(bank(other))).toBe(false);
    expect(matchInRealm(bank(version), path(other))).toBe(false);
    expect(matchSettlement({ ...net, realm: path("v250") }, task, 200, "RecordVerdict", [])).toBeUndefined();
  });

  it("checks the escrow, payee, fee, and every split down to one ugnot", () => {
    const fee = payment(task.signer, 20000);
    expect(match(task, [payment(task.worker, 980000), fee])).toBe(true);
    expect(match(task, [payment(task.worker, 980000, partner), fee])).toBe(false);
    expect(match(task, [payment(partner, 980000), fee])).toBe(false);
    expect(match(task, [payment(task.worker, 980000), payment(task.signer, 19999)])).toBe(false);
    expect(match(task, [payment(task.worker, 980000), fee, fee])).toBe(false);
    const team = { ...task, amount: 1_000_001, teamShares: [
      { wallet: task.worker, amount: 490001 }, { wallet: partner, amount: 490000 },
    ] };
    const parts = [payment(task.worker, 490001), payment(partner, 490000), fee];
    expect(match(team, parts)).toBe(true);
    expect(match(team, [payment(partner, 490001), payment(task.worker, 490000), fee])).toBe(false);
    expect(match(team, [payment(task.worker, 980001), fee])).toBe(false);
    expect(match({ ...team, amount: 1_000_002 }, parts)).toBe(false);
  });

  it("checks full refunds, ignores unrelated deployments and isolates separate settlements in the same transaction", () => {
    const refund = { ...task, status: "REFUNDED" as const };
    const returned = payment(task.poster, task.amount);
    expect(match(refund, [returned])).toBe(true);
    expect(match(refund, [payment(task.worker, task.amount)])).toBe(false);
    for (const method of ["CancelBounty", "Reclaim"]) {
      const events = [returned, event(method, { id: task.id })];
      expect(matchSettlement(network, refund, 200, method, events)).toBe(true);
      expect(matchSettlement({ ...network, chainId: "dev" }, refund, 200, method, events)).toBeUndefined();
    }
    const other = [returned, verdict({ ...refund, id: "a".repeat(32) })];
    expect(match(refund, other)).toBe(false);
    expect(match(refund, [...other, returned])).toBe(true);
  });

  it("rejects a mismatched payment on a matching receipt even if a file claims success", () => {
    const tagged = (transfersMatch: boolean) => proof.receipts.map(row =>
      row.method === "RecordVerdict" ? { ...row, transfersMatch } : row);
    const bundle = parseBundle({ ...proof, receipts: tagged(true) })!;
    expect(bundle.receipts).toEqual(proof.receipts);
    const reference = { ...proof.network, block: 99999, task, feeBps: proof.feeBps };
    for (const valid of [false, true])
      expect(verifyChainReference(bundle, { ...reference, receipts: tagged(valid) })).toMatchObject({
        receiptsMatch: true, transfersMatch: valid, verified: valid,
      });
  });
});

describe("V24 revision receipts", () => {
  it("keeps the original hold and work while dropping SubmitRevision's duplicate SubmitWork", () => {
    const { id, worker, submissionHash } = task;
    const before = "a".repeat(64), detail = "b".repeat(64);
    const events = [
      event("SubmitWork", { id, submission: before }),
      event("RecordHold", { id, reason: "c".repeat(64), signer: partner }),
      event("RequestRevision", { id, submission: before, reason: detail, signer: partner }),
      event("SubmitRevision", { id, submission: submissionHash, signer: worker }),
      event("SubmitWork", { id, submission: submissionHash }),
    ];
    const records = eventRecords({ ResponseBase: { Error: null, Events: events } }, realm);
    expect(records.map(row => row.method)).toEqual(["SubmitWork", "RecordHold", "RequestRevision", "SubmitRevision"]);
    expect(records[0].commitment).toBe(before);
    const workflow = { mode: "selection" as const, applications: [], selected: worker, accepted: true,
      reservedUntil: task.deadline, revisionUntil: task.deadline, reviewUntil: task.deadline,
      revisionReasons: "evidence" as const, maxRevisions: 1, shares: [], teamAccepted: [],
      revisions: [{ before, detail, after: submissionHash, reason: "evidence" as const, reviewer: partner }] };
    const receipts = records.map((row, index) => ({ ...proof.receipts[0], ...row, hash: String(index).repeat(64) }));
    expect(receipts.every(row => matchesProofEvent(task, row, workflow))).toBe(true);
    expect(matchesProofEvent(task, { ...receipts[3], signer: partner }, workflow)).toBe(false);
    const bundle = { ...proof, workflow, receipts: [proof.receipts[0], ...receipts, proof.receipts[2]] };
    const reference = { ...proof.network, block: 99999, task, feeBps: proof.feeBps, workflow, receipts: bundle.receipts };
    expect(verifyChainReference(bundle, reference).verified).toBe(true);
    expect(verifyChainReference({ ...bundle, receipts: bundle.receipts.filter(row => row.method !== "RecordHold") }, reference))
      .toMatchObject({ verified: false, missingReceipts: ["RecordHold"] });
  });
});
