import { artifactLimit, artifactManifest } from "./artifact-data";
import { gnot, maxSubmission, requiredFunds, toUgnot, type Funds } from "./circuit";
import { normalizeText } from "./hash";
import { inspectionKind } from "./requirement-analysis";
import { criterionKind } from "./v2-evidence";

export function bountyQuote(input: string, maxBounty: number, feeBps: number) {
  const amount = toUgnot(input);
  const error = input === "" ? "" : !amount ? "Use a positive amount with up to six decimal places."
    : amount > maxBounty ? `This realm allows up to ${gnot(maxBounty)} GNOT.` : "";
  const fee = Math.floor(amount * feeBps / 10_000);
  return {
    placeholder: gnot(Math.min(maxBounty, 100_000)),
    error,
    payment: amount && !error ? { amount, fee, net: amount - fee } : null,
  };
}

export function walletQuote(funds: Funds | null, send: number, chainId?: string) {
  if (!funds) return null;
  const minimum = requiredFunds(funds, send, chainId);
  return { minimum, shortfall: Math.max(0, minimum - funds.balance) };
}

export function evidenceRoute(criteria: string[]) {
  const clauses = criteria.map(normalizeText).filter(Boolean);
  if (!clauses.length) return null;
  const checks = clauses.map(inspectionKind);
  if (checks.includes("visual")) return "visual";
  if (checks.some(Boolean)) return "inspection";
  return clauses.some(c => criterionKind(c) === "semantic") ? "model" : "rules";
}

// Only the user-approved text is submitted. The file and its name stay in the browser.
export async function imageDigest(file: File) {
  if (!/\.jpe?g$|\.png$/i.test(file.name) || file.size > artifactLimit || !file.size)
    throw new Error("Choose a PNG or JPEG up to 1 MB.");
  const manifest = artifactManifest(file.name, new Uint8Array(await file.arrayBuffer()));
  return manifest.sha256;
}

export function hasImageDigest(text: string, digest: string) {
  return /^[0-9a-f]{64}$/.test(digest) &&
    (text.toLowerCase().match(/\b[a-f0-9]{64}\b/g) ?? []).some(item => item === digest);
}

export function withImageDigest(text: string, digest: string) {
  if (!/^[0-9a-f]{64}$/.test(digest) || hasImageDigest(text, digest)) return null;
  const result = [text.trimEnd(), "Image SHA-256 " + digest].filter(Boolean).join("\n");
  return result.length <= maxSubmission ? result : null;
}
