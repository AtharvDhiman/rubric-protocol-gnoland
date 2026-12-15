import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Certificate } from "@/components/ProofExplorer";
import { RaceReplay } from "@/components/RaceReplay";
import archive from "@/public/proofs/onyx-v25-panel.json";
import { onyxTxURL } from "./onyx-proofs";
import { panelArchive } from "./onyx-v25-panel";
import { verifyPanelEvidence } from "./panel-proof";
import { type ProofBundle, verifyBundle } from "./proof";

function fixture() {
  const record = panelArchive(archive);
  if (!record) throw new Error("Invalid panel archive");
  return record.bundle;
}

function replay(bundle: ProofBundle) {
  return renderToStaticMarkup(<RaceReplay bundle={bundle} live={false} verified={false}
    archivedOnyx={false} checks={verifyBundle(bundle)} panelValid={verifyPanelEvidence(bundle)} evidenceId="test" />);
}

describe("Race Replay event inspector", () => {
  it("links the active event to the correct certificate, even with a second proof on screen", () => {
    const bundle = fixture();
    bundle.network.rpc = "https://untrusted.invalid";
    const html = renderToStaticMarkup(<>
      <Certificate bundle={bundle} live={false} archive />
      <Certificate bundle={bundle} live={false} />
    </>);
    const jumps = [...html.matchAll(/href="#([^"]+-rubric)"/g)].map(match => match[1]);
    expect(new Set(jumps).size).toBe(2);
    for (const id of jumps) expect(html).toContain('id="' + id + '"');
    expect(html).toContain(onyxTxURL(bundle.receipts.find(row => row.method === "Seal")!));
    expect(html.match(/Inspect transaction/g)).toHaveLength(1);
    expect(html).not.toContain("untrusted.invalid");
  });

  it("shows the active submission only when both receipt and evidence match", () => {
    const bundle = fixture();
    const receipt = bundle.receipts.find(row => row.method === "SubmitWork")!;
    bundle.receipts = [receipt];
    expect(replay(bundle)).toContain('href="#test-submission"');
    expect(replay(bundle)).toContain("CAR 25");
    receipt.commitment = "a".repeat(64);
    expect(replay(bundle)).not.toMatch(/CAR 25|View evidence|GNOT paid/);
    receipt.commitment = bundle.task.submissionHash;
    bundle.evidence.submission = "Unverified work";
    expect(replay(bundle)).not.toMatch(/Unverified work|View evidence/);
  });

  it("keeps a dispute separate from payment and requires a matching terminal commitment", () => {
    const bundle = fixture();
    bundle.receipts = bundle.receipts.filter(row => row.method !== "Seal" && row.method !== "SubmitWork" &&
      row.method !== "ProposeVerdict");
    expect(replay(bundle)).toContain('href="#test-dispute"');
    expect(replay(bundle)).not.toContain("Worker payout");
    const original = bundle.receipts.find(row => row.method === "RecordVerdict")!;
    bundle.receipts = [original];
    expect(replay(bundle)).toContain("Worker payout of 0.098 test GNOT with a 0.002 test GNOT fee.");
    original.commitment = "a".repeat(64);
    expect(replay(bundle)).not.toMatch(/Worker payout|GNOT paid|View evidence/);
  });
});
