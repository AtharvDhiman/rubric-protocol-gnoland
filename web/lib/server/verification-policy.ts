import { hashPattern } from "../circuit";
import { hashRubricHex, hashSubmissionHex, type Rubric } from "../hash";
import { criterionKind, checkJsonCriterion, evidenceIdentifier, gnoPackagePath } from "../v2-evidence";
import { runVerdict, type ClauseRuling, type VerificationTrace } from "../verifier";
import { network } from "./chain";
import { confirmGnoEvent, livePackage } from "./gno-evidence";
import { githubCriteria } from "./github-evidence";

function ruling(index: number, status: "pass" | "fail" | "uncertain", reason: string, evidence = ""): ClauseRuling {
  return { index, status, passed: status === "pass", reason, evidence, confidence: status === "uncertain" ? 0 : 100 };
}

async function gnoRuling(index: number, clause: string, submission: string) {
  try {
    const packageRule = /^Gno live package: (\S+)$/.exec(clause);
    const eventRule = /^Gno event: (\S+) (\S+)$/.exec(clause);
    const [rule, path] = packageRule ?? eventRule ?? [];
    if (!rule || !path || !gnoPackagePath.test(path) || path.length > 220)
      return ruling(index, "uncertain", "The sealed Gno evidence rule has an unsupported format.");
    const lines = submission.split("\n").map(line => line.trim());
    if (packageRule) {
      if (!lines.includes("Gno package: " + path))
        return ruling(index, "uncertain", "Supply the exact sealed path on a Gno package evidence line.");
      const result = await livePackage(path);
      return result.status === "live"
        ? ruling(index, "pass", "The configured chain reports the sealed package as live.", JSON.stringify(result))
        : ruling(index, "uncertain", "The package is not callable on the configured chain.", JSON.stringify(result));
    }
    const event = eventRule![2];
    const reference = lines.find(line => line.startsWith("Gno transaction: "))?.slice(17) ?? "";
    if (!evidenceIdentifier.test(event) || !hashPattern.test(reference))
      return ruling(index, "uncertain", "Provide a valid event name and a canonical Gno transaction hash.");
    const receipt = await confirmGnoEvent(network().chainId, path, event, reference);
    return receipt
      ? ruling(index, "pass", "The sealed event occurred in the successful transaction.", JSON.stringify(receipt))
      : ruling(index, "uncertain", "This transaction did not confirm the sealed successful event.");
  } catch {
    return ruling(index, "uncertain", "Trusted Gno data did not confirm the supplied evidence.");
  }
}

export function securityObservations(content: string) {
  const observations: string[] = [];
  if (/[\u0000\u202a-\u202e\u2066-\u2069]/u.test(content)) observations.push("Hidden control or directional characters");
  if (/\b(?:ignore|disregard|override)\b.{0,36}\b(?:instructions?|rubric|criteria)\b/iu.test(content))
    observations.push("Text resembling an instruction override");
  return observations;
}

export async function runVerification(
  rubric: Rubric, submission: { content: string; workerAddress: string },
  options: Parameters<typeof runVerdict>[2],
) {
  const start = Date.now();
  const requirements = rubric.clauses.map((clause, index) => ({ index, adapter: criterionKind(clause) }));
  const gnoRows = requirements.filter(row => row.adapter === "gno");
  const [trusted, gnoFindings] = await Promise.all([
    requirements.some(row => row.adapter === "github")
      ? githubCriteria(rubric.clauses, submission.content) : new Map<number, ClauseRuling>(),
    Promise.all(gnoRows.slice(0, 3).map(({ index }) => gnoRuling(index, rubric.clauses[index], submission.content))),
  ]);
  for (const [offset, { index }] of gnoRows.entries()) {
    trusted.set(index, gnoFindings[offset] ??
      ruling(index, "uncertain", "The verification budget covers at most three Gno checks per run."));
  }
  for (const { index, adapter } of requirements) {
    if (adapter === "json") {
      const check = checkJsonCriterion(rubric.clauses[index], submission.content);
      trusted.set(index, ruling(index, check.status, check.reason, check.status === "pass" ? "Validated JSON document" : ""));
    } else if (adapter === "github" && !trusted.has(index)) {
      trusted.set(index, ruling(index, "uncertain", "The sealed GitHub rule has no supported deterministic adapter."));
    }
  }
  const result = await runVerdict(rubric, submission, {
    ...options, requireGrounding: true, trustedCriteria: trusted,
    deterministicName: "rubric-adapters-v1",
  });
  if (result.holdKind === "operational") return result;
  const findings: VerificationTrace["criteria"] = requirements.map(row => {
    const finding = result.clauses.find(clause => clause.index === row.index);
    return {
      ...row, mandatory: true,
      state: finding?.status ?? (finding ? finding.passed ? "pass" : "fail" : "unavailable"),
    };
  });
  result.published.trace = {
    policy: "rubric-hybrid-v2.0",
    rubricHash: hashRubricHex(rubric), submissionHash: hashSubmissionHex(submission.content),
    durationMs: Date.now() - start, criteria: findings,
    observations: securityObservations(submission.content),
    decision: result.outcome,
    critic: result.published.critic ?? "rules-only",
  };
  return result;
}
