import { hashPattern } from "../circuit";
import { hashRubricHex, hashSubmissionHex, type Rubric } from "../hash";
import { checkJsonCriterion, evidenceIdentifier, gnoPackagePath } from "../v2-evidence";
import { runVerdict, securityObservations, type ClauseRuling, type VerificationFinding, type VerificationTrace } from "../verifier";
import { network } from "./chain";
import { confirmGnoDeployment, confirmGnoEvent, livePackage, publicSourceDigest, publicStateValue } from "./gno-evidence";
import { githubCriteria } from "./github-evidence";
import { adapterVersion, checkCsvCriterion } from "../artifact-data";
import { analyzeRequirements } from "../requirement-analysis";

export const verificationPolicy = "rubric-hybrid-v2.2";
export { securityObservations };

function ruling(index: number, status: "pass" | "fail" | "uncertain", reason: string, evidence = ""): ClauseRuling {
  return { index, status, passed: status === "pass", reason, evidence, confidence: status === "uncertain" ? 0 : 100 };
}

async function gnoRuling(index: number, clause: string, submission: string) {
  try {
    const packageRule = /^Gno live package: (\S+)$/.exec(clause);
    const eventRule = /^Gno event: (\S+) (\S+)(?: ([A-Za-z_][A-Za-z0-9_]{0,63})=(.{1,140}))?$/.exec(clause);
    const sourceRule = /^Gno source SHA-256: (\S+) (\S+) ([a-f0-9]{64})$/.exec(clause);
    const stateRule = /^Gno state: (\S+) (\S+) (\S+) = (.{1,120})$/.exec(clause);
    const deployRule = /^Gno deployment: (\S+)$/.exec(clause);
    const [rule, path] = packageRule ?? eventRule ?? sourceRule ?? stateRule ?? deployRule ?? [];
    if (!rule || !path || !gnoPackagePath.test(path) || path.length > 220)
      return ruling(index, "uncertain", "The sealed Gno evidence rule has an unsupported format.");
    const lines = submission.split("\n").map(line => line.trim());
    if (packageRule || sourceRule || stateRule) {
      if (!lines.includes("Gno package: " + path))
        return ruling(index, "uncertain", "Supply the exact sealed path on a Gno package evidence line.");
      if (sourceRule) {
        const digest = await publicSourceDigest(path, sourceRule[2]);
        return digest === sourceRule[3]
          ? ruling(index, "pass", "The named chain source file matches the sealed digest.", digest)
          : ruling(index, "uncertain", "The chain source file does not currently match the sealed digest.");
      }
      if (stateRule) {
        const expected: unknown = JSON.parse(stateRule[4]);
        if (expected !== null && !["string", "boolean", "number"].includes(typeof expected))
          return ruling(index, "uncertain", "A sealed state value must be a scalar.");
        if (typeof expected === "number" && (!Number.isFinite(expected) ||
            (Number.isInteger(expected) && !Number.isSafeInteger(expected))))
          return ruling(index, "uncertain", "A numeric state value must be finite and within safe integer precision.");
        const value = await publicStateValue(path, stateRule[2], stateRule[3]);
        return value === expected ? ruling(index, "pass", "The named field currently matches the sealed value.",
          JSON.stringify({ path, field: stateRule[3], value }))
          : ruling(index, "uncertain", "The current realm state did not confirm the named value.");
      }
      const result = await livePackage(path);
      return result.status === "live"
        ? ruling(index, "pass", "The configured chain reports the sealed package as live.", JSON.stringify(result))
        : ruling(index, "uncertain", "The package is not callable on the configured chain.", JSON.stringify(result));
    }
    const reference = lines.find(line => line.startsWith("Gno transaction: "))?.slice(17) ?? "";
    if (deployRule && hashPattern.test(reference)) {
      const receipt = await confirmGnoDeployment(path, reference);
      return receipt ? ruling(index, "pass", "The transaction uploaded the exact currently live Gno package.", JSON.stringify(receipt))
        : ruling(index, "uncertain", "The upload transaction and active package metadata did not match.");
    }
    const event = eventRule?.[2] ?? "";
    if (!evidenceIdentifier.test(event) || !hashPattern.test(reference))
      return ruling(index, "uncertain", "Provide a valid event name and a canonical Gno transaction hash.");
    const attribute = eventRule![3] ? { key: eventRule![3], value: eventRule![4] } : undefined;
    const receipt = await confirmGnoEvent(network().chainId, path, event, reference, undefined, attribute);
    return receipt
      ? ruling(index, "pass", "The sealed event occurred in the successful transaction.", JSON.stringify(receipt))
      : ruling(index, "uncertain", "This transaction did not confirm the sealed successful event.");
  } catch {
    return ruling(index, "uncertain", "Trusted Gno data did not confirm the supplied evidence.");
  }
}

export async function trustedRulings(rubric: Rubric, content: string, requirements = analyzeRequirements(rubric.clauses)) {
  const gnoRows = requirements.filter(row => row.adapter === "gno");
  const [trusted, gnoFindings] = await Promise.all([
    requirements.some(row => row.adapter === "github")
      ? githubCriteria(rubric.clauses, content) : new Map<number, ClauseRuling>(),
    Promise.all(gnoRows.slice(0, 3).map(({ index }) => gnoRuling(index, rubric.clauses[index], content))),
  ]);
  for (const [offset, { index }] of gnoRows.entries()) {
    trusted.set(index, gnoFindings[offset] ??
      ruling(index, "uncertain", "The verification budget covers at most three Gno checks per run."));
  }
  for (const { index, adapter, issues } of requirements) {
    if (issues.some(issue => issue.startsWith("Conflicts with"))) {
      trusted.set(index, ruling(index, "uncertain", "The sealed criteria require incompatible values for this field."));
      continue;
    }
    if (adapter === "json") {
      const check = checkJsonCriterion(rubric.clauses[index], content);
      trusted.set(index, ruling(index, check.status, check.reason, check.status === "pass" ? "Validated JSON document" : ""));
    } else if (adapter === "csv") {
      const check = checkCsvCriterion(rubric.clauses[index], content);
      trusted.set(index, ruling(index, check.status, check.reason, check.evidence));
    } else if (adapter === "github" && !trusted.has(index)) {
      trusted.set(index, ruling(index, "uncertain", "The sealed GitHub rule has no supported deterministic adapter."));
    }
  }
  return trusted;
}

export async function runVerification(
  rubric: Rubric, submission: { content: string; workerAddress: string },
  options: Parameters<typeof runVerdict>[2],
) {
  const start = Date.now();
  const requirements = analyzeRequirements(rubric.clauses);
  const trusted = await trustedRulings(rubric, submission.content, requirements);
  const result = await runVerdict(rubric, submission, {
    ...options, requireGrounding: true, trustedCriteria: trusted,
    deterministicName: "rubric-adapters-v1",
  });
  if (result.holdKind === "operational") return result;
  const criteria: VerificationTrace["criteria"] = requirements.map(({ index, adapter, mandatory }) => {
    const finding = result.clauses.find(clause => clause.index === index);
    return {
      index, adapter, mandatory,
      state: finding?.status ?? (finding ? finding.passed ? "pass" : "fail" : "unavailable"),
    };
  });
  const observations = [...new Set([submission.content, rubric.title, ...rubric.clauses].flatMap(securityObservations))];
  const findings: VerificationFinding[] = [];
  for (const row of requirements) {
    findings.push({ agent: "requirement", index: row.index, status: row.issues.length ? "observation" : "pass",
      detail: row.issues.join(" ") || `Mandatory criterion routed to ${row.adapter} verification.` });
    const clause = result.clauses.find(check => check.index === row.index);
    const checked = trusted.get(row.index);
    if (checked) findings.push({ agent: "technical", index: row.index, status: checked.status ?? "uncertain", detail: checked.reason });
    findings.push({ agent: "evidence", index: row.index, status: clause?.evidence ? "pass" : "uncertain",
      detail: clause?.evidence ? "A supporting excerpt or deterministic result is attached." : "No supporting reference was confirmed." });
  }
  for (const detail of observations) findings.push({ agent: "security", status: "observation", detail });
  findings.push({
    agent: "critic", status: result.outcome === "needs_manual_review" ? "uncertain" : "pass",
    detail: result.heldReason ?? (result.published.critic === "corroborated" ? "Same-provider corroboration agreed with the guarded decision."
      : "Deterministic consistency and evidence requirements were applied."),
  });
  result.published.trace = {
    policy: verificationPolicy,
    rubricHash: hashRubricHex(rubric), submissionHash: hashSubmissionHex(submission.content),
    durationMs: Date.now() - start, criteria, adapterVersion, findings, observations,
    decision: result.outcome,
    critic: result.published.critic ?? "rules-only",
  };
  return result;
}
