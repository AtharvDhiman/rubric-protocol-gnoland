/**
 * Independent Verifier Runner Process
 *
 * Each verifier operator runs its own instance of this process with:
 *   - An isolated Gno wallet keyring & key name (`--home`, `--key`)
 *   - An independent AI provider configuration (`--provider=gemini|openai-compatible|ollama|deterministic`)
 *   - Explicit opt-in `--auto-vote` to sign & broadcast `CastVerifierVote` (defaults to prepare-only!)
 *
 * Trust note: Running multiple processes with keys controlled by the same party does NOT
 * establish operational independence. True quorum independence requires distinct operators,
 * keys, and ideally distinct model/verification providers.
 */
import { writeFile } from "node:fs/promises";
import { transactionHash } from "../lib/circuit";
import { hashVerdictHex, type Rubric } from "../lib/hash";
import { evaluateWithAdapter } from "../lib/ai/orchestrator";
import { getProviderRegistry, type AIProviderId } from "../lib/ai/providers";
import { quorumPolicy, verifierAssessmentSchema } from "../lib/quorum";
import { githubCriteria } from "../lib/server/github-evidence";
import { keyAddress, runKey, type KeyNames } from "../lib/server/gnokey";
import { verificationPolicy } from "../lib/server/verification-policy";
import { criterionKind } from "../lib/v2-evidence";

function argValue(flag: string, fallback = ""): string {
  const prefix = `--${flag}=`;
  const entry = process.argv.find((a) => a.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : fallback;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(`--${flag}`);
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000), ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || `HTTP ${res.status}`);
  return body as T;
}

async function processCycle(config: {
  origin: string;
  key: KeyNames;
  wallet: string;
  password: string;
  provider: AIProviderId;
  autoVote: boolean;
  outputDir: string;
}) {
  const jobsResp = await fetchJson<{
    version: string | null;
    network: { chainId: string; rpc: string; realm: string };
    jobs?: { id: string; submission: string; rubric: string; voteUntil: number }[];
  }>(`${config.origin}/api/v2/quorum?wallet=${config.wallet}&jobs=1`);

  if (!jobsResp.version) {
    console.log(JSON.stringify({ verifier: config.wallet, status: "unsupported-realm", chainId: jobsResp.network.chainId }));
    return 0;
  }

  const jobs = jobsResp.jobs ?? [];
  if (!jobs.length) {
    console.log(JSON.stringify({ verifier: config.wallet, status: "idle", pendingJobs: 0 }));
    return 0;
  }

  let processed = 0;
  const registry = getProviderRegistry();
  const adapter = registry[config.provider];

  for (const job of jobs) {
    const detail = await fetchJson<{
      task: {
        id: string;
        poster: string;
        worker: string;
        rubricHash: string;
        submissionHash: string;
        rubric: Rubric | null;
        submission: string | null;
      } | null;
    }>(`${config.origin}/api/circuit?id=${job.id}`);

    const task = detail.task;
    if (!task || !task.rubric || !task.submission) {
      console.warn(JSON.stringify({ verifier: config.wallet, bounty: job.id, status: "skipped", reason: "Evidence unpublished." }));
      continue;
    }
    if (task.poster === config.wallet || task.worker === config.wallet) {
      console.warn(JSON.stringify({ verifier: config.wallet, bounty: job.id, status: "rejected", reason: "Interested party conflict." }));
      continue;
    }

    const trusted = task.rubric.clauses.some((c) => criterionKind(c) === "github")
      ? await githubCriteria(task.rubric.clauses, task.submission)
      : undefined;

    const evaluation = await evaluateWithAdapter(
      adapter,
      task.rubric,
      { content: task.submission, workerAddress: task.worker },
      { trustedCriteria: trusted, useCache: false },
    );

    if (evaluation.outcome === "needs_manual_review" || evaluation.confidence < 70) {
      console.log(
        JSON.stringify({
          verifier: config.wallet,
          bounty: task.id,
          provider: config.provider,
          status: "held-for-review",
          reason: evaluation.heldReason ?? "Low confidence or uncertain clause.",
        }),
      );
      continue;
    }

    const assessment = verifierAssessmentSchema.parse({
      policy: quorumPolicy,
      evaluationPolicy: verificationPolicy,
      chainId: jobsResp.network.chainId,
      realm: jobsResp.network.realm,
      bounty: task.id,
      rubric: task.rubricHash,
      submission: task.submissionHash,
      verifier: config.wallet,
      approved: evaluation.outcome === "approved",
      confidence: evaluation.confidence,
      evaluatedAt: new Date().toISOString(),
      model: evaluation.model,
      clauses: evaluation.clauses.map(({ index, passed, reason, evidence }) => ({ index, passed, reason, evidence })),
    });

    const digest = hashVerdictHex(assessment);
    const args = [task.id, task.submissionHash, digest, String(assessment.approved), String(assessment.confidence)];

    if (config.outputDir) {
      const file = `${config.outputDir}/vote-${task.id}-${config.wallet.slice(0, 10)}.json`;
      await writeFile(file, JSON.stringify({ assessment, method: "CastVerifierVote", args }, null, 2) + "\n", {
        mode: 0o600,
      });
    }

    if (!config.autoVote) {
      console.log(JSON.stringify({ verifier: config.wallet, bounty: task.id, status: "prepared", method: "CastVerifierVote", args, digest }));
      processed++;
      continue;
    }

    const output = await runKey(
      config.key,
      [
        "maketx",
        "call",
        "-home",
        config.key.home,
        "-insecure-password-stdin",
        "-chainid",
        jobsResp.network.chainId,
        "-remote",
        jobsResp.network.rpc,
        "-pkgpath",
        jobsResp.network.realm,
        "-func",
        "CastVerifierVote",
        "-gas-wanted",
        "20000000",
        "-gas-fee",
        "25000ugnot",
        "-max-deposit",
        "6000000ugnot",
        ...args.flatMap((v) => ["-args", v]),
        config.key.name,
      ],
      config.password + "\n",
    );
    const tx = transactionHash(output.match(/^TX HASH:\s+(\S+)/m)?.[1]);
    if (!tx || !/^OK!$/m.test(output)) throw new Error("Failed to broadcast CastVerifierVote.");

    const published = await fetchJson<{ digest: string; receiptIndexed?: boolean }>(`${config.origin}/api/v2/quorum`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assessment, tx }),
    });
    console.log(
      JSON.stringify({
        verifier: config.wallet,
        bounty: task.id,
        provider: config.provider,
        model: evaluation.model,
        status: "voted",
        approved: assessment.approved,
        confidence: assessment.confidence,
        tx,
        receiptIndexed: published.receiptIndexed,
      }),
    );
    processed++;
  }
  return processed;
}

async function main() {
  const origin = argValue("origin", process.env.RUBRIC_APP_ORIGIN || "http://127.0.0.1:3100").replace(/\/$/, "");
  const home = argValue("home", process.env.RUBRIC_GNOKEY_HOME || "");
  const keyName = argValue("key", process.env.RUBRIC_VERIFIER_KEY || "");
  const bin = argValue("bin", process.env.RUBRIC_GNOKEY_BIN || "gnokey");
  const wsl = hasFlag("wsl") || process.env.RUBRIC_GNOKEY_WSL === "1";
  const password = process.env.RUBRIC_GNOKEY_PASSWORD || "";
  const provider = argValue("provider", "deterministic") as AIProviderId;
  const once = hasFlag("once");
  const autoVote = hasFlag("auto-vote");
  const pollMs = Math.max(2000, Number(argValue("poll-ms", "15000")) || 15000);
  const outputDir = argValue("out", "");

  if (!home || !keyName || (autoVote && !password)) {
    throw new Error("Usage: tsx scripts/verifier-runner.ts --origin=<url> --home=<dir> --key=<name> [--provider=deterministic|gemini|ollama|openai-compatible] [--auto-vote] [--once]");
  }

  const url = new URL(origin);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))) {
    throw new Error("Origin must be HTTPS or loopback HTTP.");
  }

  const key: KeyNames = { bin, home, name: keyName, wsl };
  const wallet = await keyAddress(key);
  if (!wallet) throw new Error(`Wallet key ${keyName} not found in ${home}.`);

  do {
    await processCycle({ origin: url.origin, key, wallet, password, provider, autoVote, outputDir });
    if (!once) await new Promise((r) => setTimeout(r, pollMs));
  } while (!once);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Verifier runner failed.");
  process.exitCode = 1;
});
