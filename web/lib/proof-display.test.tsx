import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Certificate } from "../components/ProofExplorer";
import { parseBundle, type ProofBundle } from "./proof";

function fixture(file: string) {
  const bundle = parseBundle(JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8")));
  if (!bundle) throw new Error("Unreadable proof fixture");
  return bundle;
}

const automated = "../../docs/local-proof-example.json";
const reviewed = "../public/examples/local-review-proof.json";
const quorum = "../public/examples/local-quorum-proof.json";
const view = (bundle: ProofBundle) => renderToStaticMarkup(<Certificate bundle={bundle} live={false} />);

describe("Proof Explorer and Race Replay", () => {
  it("shows the approved clauses, fee and net payout without inventing a challenge or hold", () => {
    const bundle = fixture(automated);
    const output = view(bundle);
    for (const text of ["AI verdict", "1 GNOT in escrow", "0.98 GNOT paid", "0.02", "Pass · 100%",
      "The submitted codeword is VIOLET.", "Count: 42.", "Copy Poster", "Copy Decision signer",
      "Imported data · chain provenance unchecked", ...bundle.receipts.map(row => row.hash)]) expect(output).toContain(text);
    expect(output).not.toMatch(/Challenge opened|Verdict proposed|Independent review requested|Review hold|Inspect transaction/);
    bundle.receipts = bundle.receipts.filter(row => row.method !== "RecordVerdict");
    expect(view(bundle)).not.toContain("0.98 GNOT paid");
  });

  it("separates signed review messages, human criteria and a refund", () => {
    const output = view(fixture(reviewed));
    for (const text of ["Independent human review", "Signature matches · Signed for", "Signed off-chain",
      "Independent review requested", "1 GNOT refunded", 'data-result="Pass"', 'data-result="Fail"',
      "The fixture includes VIOLET.", "Count evidence was rejected in this test fixture."]) expect(output).toContain(text);
    expect(output).not.toContain("GNOT paid");
  });

  it("distinguishes the quorum proposal, dispute and final human decision", () => {
    const output = view(fixture(quorum));
    for (const text of ["2 of 3 sealed verifier wallets · 2 recorded votes", "The supplied quorum commitments match.",
      "Proposed quorum verdict", "Challenge opened", "Independent human review", "0.098 GNOT paid"]) expect(output).toContain(text);
    expect(output.indexOf("Proposed quorum verdict")).toBeLessThan(output.indexOf("Authorized verdict · Matches commitment"));
  });

  it("withholds altered evidence and ignores untrusted network links when importing JSON", () => {
    const bundle = fixture(automated);
    bundle.network.rpc = "https://untrusted.invalid";
    bundle.evidence.rubric = { title: "Forged title", clauses: ["Unverified requirement"] };
    bundle.evidence.verdict = { summary: "Forged summary" };
    expect(view(bundle)).toContain("Sealed criteria · Commitment mismatch");
    expect(view(bundle)).not.toMatch(/Forged title|Forged summary|untrusted\.invalid/);
  });

  it("shows every team member and distinguishes sealed shares from completed payments", () => {
    const bundle = fixture(automated);
    const shares = [{ wallet: bundle.task.worker, amount: 490001 }, { wallet: fixture(reviewed).task.worker, amount: 489999 }];
    bundle.task.teamShares = shares;
    bundle.workflow = { mode: "team", applications: [], selected: "", reservedUntil: 0, accepted: false,
      revisionUntil: 0, reviewUntil: bundle.task.deadline, revisionReasons: "", maxRevisions: 0, revisions: [],
      shares, teamAccepted: shares.map(share => share.wallet) };
    const output = view(bundle);
    for (const text of ["Team payouts", "2 of 2 members accepted", "Member 1 · 0.490001 GNOT", "Member 2 · 0.489999 GNOT",
      ...shares.map(share => share.wallet)]) expect(output).toContain(text);
    bundle.task.status = "REFUNDED";
    expect(view(bundle)).toContain("Sealed team allocations");
    expect(view(bundle)).not.toContain("Team payouts");
  });

  it("renders the assignment and revision hashes separately from the final decision", () => {
    const bundle = fixture(reviewed);
    const detail = "b".repeat(64), before = "a".repeat(64);
    bundle.workflow = { mode: "selection", applications: [], selected: bundle.task.worker, accepted: true,
      reservedUntil: bundle.task.deadline, revisionUntil: bundle.task.deadline, reviewUntil: bundle.task.deadline,
      revisionReasons: "evidence", maxRevisions: 1, shares: [], teamAccepted: [],
      revisions: [{ before, detail, after: bundle.task.submissionHash, reason: "evidence", reviewer: bundle.task.signer }] };
    const output = view(bundle);
    for (const text of ["Assignment accepted", "Revision 1 · Evidence · Resubmitted", "Requesting reviewer",
      "Revised work hash", before, detail, bundle.task.submissionHash]) expect(output).toContain(text);
  });
});
