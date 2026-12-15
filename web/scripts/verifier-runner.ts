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
import { join } from "node:path";
import { transactionHash, type CircuitNetwork } from "../lib/circuit";
import { hashVerdictHex } from "../lib/hash";
import { evaluateWithAdapter } from "../lib/ai/orchestrator";
import { getProviderRegistry, type AIProviderId } from "../lib/ai/providers";
import { quorumPolicy, verifierAssessmentSchema } from "../lib/quorum";
import { readBoundedJson } from "../lib/server/bounded-json";
import { keyAddress, runKey, type KeyNames } from "../lib/server/gnokey";
import { trustedRulings, verificationPolicy } from "../lib/server/verification-policy";
import { assignmentPage, checkEvidence, checkNetwork, currentAssignment, verifierNetwork, type Assignment } from "../lib/server/verification-policy-vote";
import { checkVerifierDeployment, cliDeployment } from "./cli-deployment";

function argValue(flag: string, fallback = ""): string {
  const prefix = `--${flag}=`;
  const entry = process.argv.find((a) => a.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : fallback;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(`--${flag}`);
}

async function fetchJson(url: string, init?: RequestInit) {
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000), ...init });
  if (!res.ok) throw new Error(`Application returned HTTP ${res.status}.`);
  const body = await readBoundedJson(res, 512_000);
  if (!body.ok) throw new Error("Invalid application response.");
  return body.value;
}

// Avoid judging the same uncast vote on every poll. Retry operational failures after cooldown.
const observed = new Map<string, number>();

async function processCycle(config: {
  net: CircuitNetwork;
  routes: Pick<ReturnType<typeof cliDeployment>, "quorumApi" | "circuitApi">;
  origin: string;
  key: KeyNames;
  wallet: string;
  password: string;
  provider: AIProviderId;
  autoVote: boolean;
  outputDir: string;
}) {
  const { net } = config;
  const jobs = new Map<string, Assignment>();
  const cursors = new Set<string>();
  let cursor = "";
  do {
    if (cursors.has(cursor) || cursors.size >= 16) throw new Error("Invalid or excessive assignment pagination.");
    cursors.add(cursor);
    const page = assignmentPage.parse(await fetchJson(
      `${config.origin}${config.routes.quorumApi}?wallet=${config.wallet}&jobs=1${cursor ? "&cursor=" + cursor : ""}`,
    ));
    checkNetwork(net, page.network);
    if (!page.version) {
      console.log(JSON.stringify({ verifier: config.wallet, status: "unsupported-realm", chainId: net.chainId }));
      return 0;
    }
    for (const job of page.jobs ?? []) jobs.set(job.id, job);
    cursor = page.nextCursor ?? "";
  } while (cursor);
  if (!jobs.size) {
    console.log(JSON.stringify({ verifier: config.wallet, status: "idle", pendingJobs: 0 }));
    return 0;
  }

  let processed = 0;
  const registry = getProviderRegistry();
  const adapter = registry[config.provider];

  for (const [id, until] of observed) if (until <= Date.now()) observed.delete(id);
  for (const job of jobs.values()) {
    const identity = job.id + ":" + job.submission;
    if (observed.has(identity)) continue;
    let task, evidence;
    try {
      ({ task } = await currentAssignment(net, job.id, config.wallet, job));
      evidence = checkEvidence(net, task, await fetchJson(`${config.origin}${config.routes.circuitApi}?id=${job.id}`));
    } catch {
      console.warn(JSON.stringify({ verifier: config.wallet, bounty: job.id, status: "skipped", reason: "Unconfirmed assignment or evidence." }));
      continue;
    }

    const { rubric, submission } = evidence;
    const trusted = await trustedRulings(rubric, submission);

    const evaluation = await evaluateWithAdapter(
      adapter,
      rubric,
      { content: submission, workerAddress: task.worker },
      { trustedCriteria: trusted, useCache: false },
    );

    observed.set(identity, evaluation.status === "answered" ? job.voteUntil * 1000 : Date.now() + 900_000);
    if (evaluation.status !== "answered" || evaluation.outcome === "needs_manual_review" || evaluation.confidence < 70) {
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
      chainId: net.chainId,
      realm: net.realm,
      bounty: task.id,
      rubric: task.rubricHash,
      submission: task.submissionHash,
      verifier: config.wallet,
      approved: evaluation.outcome === "approved",
      confidence: evaluation.confidence,
      evaluatedAt: new Date().toISOString(),
      model: evaluation.model,
      clauses: evaluation.clauses.map(({ index, passed, reason, evidence }) => ({ index, passed, reason, evidence }))
        .sort((a, b) => a.index - b.index),
    });

    const digest = hashVerdictHex(assessment);
    const args = [task.id, task.submissionHash, digest, String(assessment.approved), String(assessment.confidence)];

    if (config.outputDir) {
      const file = join(config.outputDir, `vote-${task.id}-${digest}.json`);
      await writeFile(file, JSON.stringify({ assessment, method: "CastVerifierVote", args }, null, 2) + "\n", {
        mode: 0o600, flag: "wx",
      });
    }

    if (!config.autoVote) {
      console.log(JSON.stringify({ verifier: config.wallet, bounty: task.id, status: "prepared", method: "CastVerifierVote", args, digest }));
      processed++;
      continue;
    }

    const { rpc } = await currentAssignment(net, job.id, config.wallet, job);
    const output = await runKey(
      config.key,
      [
        "maketx",
        "call",
        "-home",
        config.key.home,
        "-insecure-password-stdin",
        "-chainid",
        net.chainId,
        "-remote",
        rpc,
        "-pkgpath",
        net.realm,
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

    console.log(JSON.stringify({ status: "broadcast", tx, digest }));
    const published = await fetchJson(config.origin + config.routes.quorumApi, {
      method: "POST",
      headers: { "content-type": "application/json", origin: config.origin },
      body: JSON.stringify({ assessment, tx }),
    });
    if (!published || typeof published !== "object" || !("digest" in published) || published.digest !== digest)
      throw new Error("Published evidence digest did not match the saved assessment.");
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
        receiptIndexed: "receiptIndexed" in published && published.receiptIndexed === true,
      }),
    );
    processed++;
  }
  return processed;
}

async function main() {
  const routes = cliDeployment(process.argv.slice(2));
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

  if (!home || !keyName || (autoVote && (!password || !outputDir)) || !Object.hasOwn(getProviderRegistry(), provider)) {
    throw new Error("Usage: tsx scripts/verifier-runner.ts [--v24|--v25] --origin=<url> --home=<dir> --key=<name> [--provider=deterministic|gemini|ollama|openai-compatible] [--auto-vote --out=<dir>] [--once]");
  }

  const net = verifierNetwork(autoVote);
  checkVerifierDeployment(net, routes.version);
  const url = new URL(origin);
  if (url.origin !== origin || (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)))) {
    throw new Error("Origin must be HTTPS or loopback HTTP.");
  }

  const key: KeyNames = { bin, home, name: keyName, wsl };
  const wallet = await keyAddress(key);
  if (!wallet) throw new Error(`Wallet key ${keyName} not found in ${home}.`);

  do {
    await processCycle({ origin: url.origin, net, routes, key, wallet, password, provider, autoVote, outputDir });
    if (!once) await new Promise((r) => setTimeout(r, pollMs));
  } while (!once);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Verifier runner failed.");
  process.exitCode = 1;
});
