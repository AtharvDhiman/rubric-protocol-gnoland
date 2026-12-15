import { pathToFileURL } from "node:url";

// No user-supplied endpoints or redirects. This job carries the production scheduler secret.
const circuit = "https://rubric-protocol-gnoland.vercel.app/api/circuit";
const realm = "gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit";
const indexTimeout = 55_000;
const maxPasses = 7;
const acceptableLag = 50;

class TransientError extends Error {}

async function read(path, timeout, token) {
  let response;
  try {
    response = await fetch(circuit + path, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
      headers: token ? { authorization: "Bearer " + token } : {},
    });
  } catch {
    throw new TransientError("Monitor request failed.");
  }
  if (response.status === 429 || response.status >= 500) throw new TransientError("Monitor temporarily unavailable.");
  if (!response.ok) throw new Error("Monitor request refused.");
  try {
    return await response.json();
  } catch {
    throw new Error("Monitor returned an invalid response.");
  }
}

function remainingBlocks(result) {
  if (result?.awaitingApproval === true) return 0;
  // A busy index lease returns no checkpoint. A deferred realm also needs another pass.
  if (result?.deferred === true || (result?.indexed === false && result.index === null)) return null;
  const remaining = result?.index?.remaining;
  if (!Number.isSafeInteger(remaining) || remaining < 0) throw new Error("Invalid receipt checkpoint.");
  return remaining;
}

async function indexReceipts(token, deadline) {
  let delay = 0;
  for (let pass = 1; pass <= maxPasses; pass++) {
    if (Date.now() + delay + indexTimeout > deadline) break;
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const data = await read("/monitor?work=index", indexTimeout, token);
      const lags = [remainingBlocks(data)];
      if (data.v24 !== undefined) lags.push(remainingBlocks(data.v24));
      if (data.v25 !== undefined) lags.push(remainingBlocks(data.v25));
      console.log(`Receipt pass ${pass} · blocks remaining (V1, V24 and V25 if enabled) ${lags.map(n => n ?? "deferred").join(", ")}`);
      if (lags.every(n => n !== null && n <= acceptableLag)) return;
      delay = lags.includes(null) ? 5_000 : 0;
    } catch (error) {
      if (!(error instanceof TransientError) || pass === maxPasses || Date.now() + 5_000 + indexTimeout > deadline)
        throw error;
      delay = 5_000;
    }
  }
  console.warn("::warning::Receipt recovery reached its budget. The next run resumes from saved checkpoints.");
}

export async function recoverOnyx() {
  const token = process.env.WORKER_TOKEN?.trim();
  if (!token || token.length < 24) throw new Error("Missing scheduler credential.");
  const deadline = Date.now() + 240_000;
  const state = await read("/health", 12_000).catch(async error => {
    if (!(error instanceof TransientError)) throw error;
    await new Promise(resolve => setTimeout(resolve, 5_000));
    return read("/health", 12_000);
  });
  if (state?.network !== "onyx-1" || state.realm !== realm) throw new Error("Unexpected production realm.");
  if (state.callable !== true) {
    console.warn("::warning::Production realm is unavailable or awaiting approval.");
    return;
  }
  // The verification request is never retried here. The server controls leases, queues and provider quotas.
  const jobs = [indexReceipts(token, deadline)];
  if (process.env.RUN_VERIFIER === "true") jobs.push(read("/monitor?work=verify", 100_000, token));
  const outcomes = await Promise.allSettled(jobs);
  if (outcomes.some(job => job.status === "rejected")) throw new Error("A scheduled workload failed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  recoverOnyx().catch(() => {
    console.error("Onyx recovery failed. Check the scheduler credential, deployment and monitor health.");
    process.exitCode = 1;
  });
}
