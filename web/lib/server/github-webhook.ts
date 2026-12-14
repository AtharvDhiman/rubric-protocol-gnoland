import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import * as z from "zod";

export const repositoryName = /^(?![.]{1,2}\/)[a-zA-Z0-9_.-]{1,100}\/(?![.]{1,2}$)[a-zA-Z0-9_.-]{1,100}$/;
const payloadSchema = z.object({
  action: z.string().regex(/^[a-z_]{1,40}$/).optional(),
  repository: z.object({ full_name: z.string().regex(repositoryName), private: z.literal(false) }),
  pull_request: z.object({ number: z.number().int().positive() }).optional(),
  workflow_run: z.object({ id: z.number().int().positive() }).optional(),
  release: z.object({ id: z.number().int().positive() }).optional(),
  hook_id: z.number().int().positive().optional(),
});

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
    if (type === "ping" && parsed.hook_id && !parsed.action && !parsed.workflow_run && !parsed.pull_request && !parsed.release)
      return { digest: createHash("sha256").update(body).digest("hex"), delivery: delivery.toLowerCase(), repository,
        type, action: "ping", resource: "" };
    const resource = type === "pull_request" && parsed.pull_request && !parsed.workflow_run && !parsed.release
      ? `https://github.com/${repository}/pull/${parsed.pull_request.number}`
      : type === "workflow_run" && parsed.workflow_run && !parsed.pull_request && !parsed.release
        ? `https://github.com/${repository}/actions/runs/${parsed.workflow_run.id}` : "";
    if (!resource || !type || !parsed.action) return null;
    return { digest: createHash("sha256").update(body).digest("hex"), delivery: delivery.toLowerCase(),
      repository, type, action: parsed.action, resource };
  } catch { return null; }
}
