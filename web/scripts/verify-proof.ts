import { readFile, stat } from "node:fs/promises";
import { verifyPanelEvidence } from "../lib/panel-proof";
import { parseBundle, verifyBundle, verifyQuorumEvidence, verifyReviewActivity } from "../lib/proof";

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: npm run verify:proof -- <bundle.json>");
  if ((await stat(path)).size > 300_000) throw new Error("Evidence bundle is too large.");
  const bundle = parseBundle(JSON.parse(await readFile(path, "utf8")));
  if (!bundle) throw new Error("Invalid Rubric proof bundle.");
  const results = verifyBundle(bundle);
  console.table(results);
  const trail = verifyReviewActivity(bundle);
  const quorum = verifyQuorumEvidence(bundle);
  const panel = verifyPanelEvidence(bundle);
  if (bundle.panel) console.log(panel ? "Consistent panel history." : "Panel history does not verify.");
  if (bundle.task.quorumThreshold) console.log(quorum ? "Matching quorum commitments." : "Quorum commitments do not verify.");
  if (trail.length) {
    console.table(
      trail.map(({ record, signature }) => ({
        kind: record.kind,
        signer: record.signer,
        status: signature ? "matching signature" : "unverified signature",
      })),
    );
  }
  console.log(
    "Offline verification checks evidence against the supplied digests. Check those digests against the referenced Gno.land realm independently.",
  );
  if (
    results.some((item) => item.status === "mismatch" || item.status === "missing") ||
    trail.some((item) => !item.signature) || !quorum || !panel
  )
    process.exitCode = 2;
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
