import { writeFile } from "node:fs/promises";
import { addressPattern, idPattern } from "../lib/circuit";
import { hashVerdictHex } from "../lib/hash";
import { quorumPolicy, verifierAssessmentSchema } from "../lib/quorum";
import { readBoundedJson } from "../lib/server/bounded-json";
import { checkEvidence, currentAssignment, verifierNetwork } from "../lib/server/verification-policy-vote";
import { runVerification, verificationPolicy } from "../lib/server/verification-policy";
import { judgeConfigured } from "../lib/verifier";
import { criterionKind } from "../lib/v2-evidence";
import { checkVerifierDeployment, cliDeployment } from "./cli-deployment";

async function main() {
  const { version, args, circuitApi } = cliDeployment(process.argv.slice(2));
  const [origin, id, wallet, destination] = args;
  if (args.length !== 4 || !origin || !idPattern.test(id ?? "") || !addressPattern.test(wallet ?? "") || !destination)
    throw new Error("Usage: tsx scripts/prepare-verifier-vote.ts [--v24|--v25] <app-origin> <bounty-id> <verifier-wallet> <new-report.json>");
  const url = new URL(origin);
  if (url.origin !== origin.replace(/\/$/, "") || (url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))))
    throw new Error("Use an HTTPS origin or a local development origin.");
  async function read(path: string) {
    const response = await fetch(url.origin + path, { redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Application returned HTTP ${response.status}.`);
    const body = await readBoundedJson(response, 512_000);
    if (!body.ok) throw new Error("Invalid application response.");
    return body.value;
  }
  const net = verifierNetwork(false);
  checkVerifierDeployment(net, version);
  const [snapshot, { task }] = await Promise.all([
    read(circuitApi + "?id=" + id), currentAssignment(net, id, wallet),
  ]);
  const { rubric, submission } = checkEvidence(net, task, snapshot);
  const usesModel = rubric.clauses.some((clause: string) => criterionKind(clause) === "semantic");
  if (usesModel && !judgeConfigured("gemini")) throw new Error("A separately operated Gemini key is required for semantic criteria.");
  const result = await runVerification(rubric, { content: submission, workerAddress: task.worker }, { provider: "gemini" });
  if (result.outcome === "needs_manual_review" || result.confidence < 70)
    throw new Error("Verification could not produce a decisive report. Leave the bounty for independent review.");
  const assessment = verifierAssessmentSchema.parse({
    policy: quorumPolicy, evaluationPolicy: verificationPolicy, chainId: net.chainId, realm: net.realm,
    bounty: task.id, rubric: task.rubricHash, submission: task.submissionHash, verifier: wallet,
    approved: result.outcome === "approved", confidence: result.confidence, evaluatedAt: new Date().toISOString(),
    model: result.model, clauses: result.clauses.map(clause => ({
      index: clause.index, passed: clause.passed, reason: clause.reason, evidence: clause.evidence,
    })),
  });
  await writeFile(destination, JSON.stringify(assessment, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  console.log(JSON.stringify({
    chainId: net.chainId, realm: net.realm, method: "CastVerifierVote",
    args: [task.id, task.submissionHash, hashVerdictHex(assessment), String(assessment.approved), String(assessment.confidence)],
  }));
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Verifier preparation failed."); process.exitCode = 1; });
