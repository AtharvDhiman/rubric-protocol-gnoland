import { writeFile } from "node:fs/promises";
import { addressPattern, idPattern, matchesRubric, matchesSubmission } from "../lib/circuit";
import { hashVerdictHex } from "../lib/hash";
import { quorumPolicy, verifierAssessmentSchema } from "../lib/quorum";
import { chainTime, getTask, getVerifierQuorum, network } from "../lib/server/chain";
import { runVerification, verificationPolicy } from "../lib/server/verification-policy";
import { judgeConfigured } from "../lib/verifier";
import { criterionKind } from "../lib/v2-evidence";

async function main() {
  const [origin, id, wallet, destination] = process.argv.slice(2);
  if (!origin || !idPattern.test(id ?? "") || !addressPattern.test(wallet ?? "") || !destination)
    throw new Error("Usage: tsx scripts/prepare-verifier-vote.ts <app-origin> <bounty-id> <verifier-wallet> <new-report.json>");
  const url = new URL(origin);
  if (url.origin !== origin.replace(/\/$/, "") || (url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))))
    throw new Error("Use an HTTPS origin or a local development origin.");
  async function read(path: string) {
    const response = await fetch(url.origin + path, { redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Application returned HTTP ${response.status}.`);
    return response.json();
  }
  const [snapshot, task, quorum, now] = await Promise.all([
    read("/api/circuit?id=" + id), getTask(id), getVerifierQuorum(id), chainTime(),
  ]);
  const net = network();
  if (snapshot.network?.realm !== net.realm || snapshot.network?.chainId !== net.chainId)
    throw new Error("Set RUBRIC_CHAIN_ID, RUBRIC_RPC and RUBRIC_REALM for the exact application realm.");
  if (task?.status !== "SUBMITTED" || !quorum || quorum.referable || !quorum.members.includes(wallet) ||
    quorum.votes.some(vote => vote.verifier === wallet) || quorum.voteUntil <= now)
    throw new Error("This wallet has no current uncast vote for the submission.");
  const { rubric, submission } = snapshot.task ?? {};
  if (!matchesRubric(task, rubric) || !matchesSubmission(task, submission))
    throw new Error("Publish the rubric and submission that match the on-chain commitments first.");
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
