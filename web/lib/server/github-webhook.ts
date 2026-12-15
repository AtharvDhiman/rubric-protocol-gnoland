import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { onyxV24Realm } from "../onyx-v24";
import { isV25Realm } from "../realm-release";
import { network } from "./realm-context";
import * as z from "zod";

export const repositoryName = /^(?![.]{1,2}\/)[a-zA-Z0-9_.-]{1,100}\/(?![.]{1,2}$)[a-zA-Z0-9_.-]{1,100}$/;
const payloadSchema = z.object({
  action: z.string().regex(/^[a-z_]{1,40}$/).optional(),
  repository: z.object({ full_name: z.string().regex(repositoryName), private: z.literal(false) }),
  issue: z.object({ number: z.number().int().positive(), pull_request: z.never().optional() }).optional(),
  pull_request: z.object({ number: z.number().int().positive() }).optional(),
  workflow_run: z.object({ id: z.number().int().positive() }).optional(),
  release: z.object({ id: z.number().int().positive() }).optional(),
  hook_id: z.number().int().positive().optional(),
});

export function githubWebhookSecret() {
  const net = network();
  const primary = process.env.RUBRIC_GITHUB_WEBHOOK_SECRET?.trim() ?? "";
  // GitHub signs the body without the URL. Give each new endpoint a distinct key.
  const v24 = process.env.RUBRIC_GITHUB_WEBHOOK_SECRET_V24?.trim() ?? "";
  if (isV25Realm(net)) {
    const v25 = process.env.RUBRIC_GITHUB_WEBHOOK_SECRET_V25?.trim() ?? "";
    return v25 && v25 !== primary && v25 !== v24 ? v25 : "";
  }
  if (net.chainId !== "onyx-1" || net.realm !== onyxV24Realm) return primary;
  return v24 && v24 !== primary ? v24 : "";
}

export function configuredRepos() {
  return (process.env.RUBRIC_GITHUB_REPOS ?? "").split(",").map(item => item.trim().toLowerCase()).filter(item => repositoryName.test(item)).slice(0, 8);
}

export function verifyGitHubDelivery(body: Uint8Array, headers: Headers, secret: string) {
  const signature = headers.get("x-hub-signature-256") ?? "";
  const delivery = headers.get("x-github-delivery") ?? "";
  const type = headers.get("x-github-event");
  if (secret.length < 24 || !/^sha256=[a-f0-9]{64}$/.test(signature) || !z.uuid().safeParse(delivery).success)
    return null;
  const actual = Buffer.from(signature.slice(7), "hex");
  const expected = createHmac("sha256", secret).update(body).digest();
  if (!timingSafeEqual(actual, expected)) return null;
  try {
    const parsed = payloadSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)));
    const repository = parsed.repository.full_name.toLowerCase();
    if ([parsed.issue, parsed.pull_request, parsed.workflow_run, parsed.release, parsed.hook_id].filter(Boolean).length !== 1) return null;
    if (type === "ping" && parsed.hook_id && !parsed.action && !parsed.workflow_run && !parsed.pull_request && !parsed.release)
      return { digest: createHash("sha256").update(body).digest("hex"), delivery: delivery.toLowerCase(), repository,
        type, action: "ping", resource: "" };
    const resource = type === "issues" && parsed.issue
      ? "https://github.com/" + repository + "/issues/" + parsed.issue.number
      : type === "pull_request" && parsed.pull_request && !parsed.workflow_run && !parsed.release
      ? `https://github.com/${repository}/pull/${parsed.pull_request.number}`
      : type === "workflow_run" && parsed.workflow_run && !parsed.pull_request && !parsed.release
        ? `https://github.com/${repository}/actions/runs/${parsed.workflow_run.id}` : "";
    if (!resource || !type || !parsed.action) return null;
    return { digest: createHash("sha256").update(body).digest("hex"), delivery: delivery.toLowerCase(),
      repository, type, action: parsed.action, resource };
  } catch { return null; }
}

export function tracksDelivery(sub: { active: boolean; trackIssues: boolean; trackPrs: boolean; trackWorkflows: boolean }, type: string) {
  return sub.active && (type === "issues" && sub.trackIssues || type === "pull_request" && sub.trackPrs ||
    type === "workflow_run" && sub.trackWorkflows);
}
