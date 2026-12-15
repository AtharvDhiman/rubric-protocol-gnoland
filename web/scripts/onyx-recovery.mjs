import { pathToFileURL } from "node:url";

// No user-supplied endpoints or redirects. This job carries the production scheduler secret.
const api = "https://rubric-protocol-gnoland.vercel.app/api";
const v25Health = "/v25/circuit/health";
const realm = "gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit";
const indexTimeout = 55_000;
const maxPasses = 7;
const acceptableLag = 50;

class TransientError extends Error {}

async function read(path, timeout, token, recoverV25 = false) {
  let response;
  try {
    response = await fetch(api + path, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeout),
      headers: token ? { authorization: "Bearer " + token } : {},
    });
  } catch {
    throw new TransientError("Monitor request failed.");
  }
  // A deployment from before the cutover may not expose a V25 route yet.
  if (path === v25Health && [404, 503].includes(response.status)) return undefined;
  if (recoverV25 && response.status === 503) {
    // The combined monitor returns 503 when *any* realm fails. Only tolerate
    // the already confirmed V1 outage, keeping V24 and V25 failures visible.
    const data = await response.json().catch(() => null);
    if (data?.error && !data.v24?.error && !data.v25?.error && Array.isArray(data.v25?.results)) return data;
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

async function indexReceipts(token, deadline, recoverV25) {
  let delay = 0;
  for (let pass = 1; pass <= maxPasses; pass++) {
    if (Date.now() + delay + indexTimeout > deadline) break;
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const data = await read("/circuit/monitor?work=index", indexTimeout, token, recoverV25);
      if (recoverV25 && !data?.v25) throw new Error("Missing V25 receipt checkpoint.");
      const lags = recoverV25 && data.error ? [] : [remainingBlocks(data)];
      if (data.v24 !== undefined) lags.push(remainingBlocks(data.v24));
      if (data.v25 !== undefined) lags.push(remainingBlocks(data.v25));
      const scopes = [!(recoverV25 && data.error) && "V1", data.v24 && "V24", data.v25 && "V25"].filter(Boolean);
      console.log(`Receipt pass ${pass} · blocks remaining (${scopes.join(", ")}) ${lags.map(n => n ?? "deferred").join(", ")}`);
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
  const state = await read("/circuit/health", 12_000).catch(async error => {
    if (!(error instanceof TransientError)) throw error;
    await new Promise(resolve => setTimeout(resolve, 5_000));
    return read("/circuit/health", 12_000);
  });
  if (state?.network !== "onyx-1" || state.realm !== realm) throw new Error("Unexpected production realm.");
  const recoverV25 = state.callable !== true;
  if (recoverV25) {
    const current = await read(v25Health, 12_000);
    if (current !== undefined && (current?.network !== "onyx-1" || current.realm !== realm + "/v25"))
      throw new Error("Unexpected production realm.");
    if (current?.callable !== true) {
      console.warn("::warning::Production realm is unavailable or awaiting approval.");
      return;
    }
    console.warn("::warning::V1 is unavailable. Continuing scheduled recovery for Onyx V25.");
  }
  // The verification request is never retried here. The server controls leases, queues and provider quotas.
  const jobs = [indexReceipts(token, deadline, recoverV25)];
  if (process.env.RUN_VERIFIER === "true") jobs.push(read("/circuit/monitor?work=verify", 100_000, token, recoverV25));
  const outcomes = await Promise.allSettled(jobs);
  if (outcomes.some(job => job.status === "rejected")) throw new Error("A scheduled workload failed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  recoverOnyx().catch(() => {
    console.error("Onyx recovery failed. Check the scheduler credential, deployment and monitor health.");
    process.exitCode = 1;
  });
}
