import * as z from "zod";
import { createHash } from "node:crypto";
import { scope } from "@/lib/server/chain";
import { privateRepoIntegrationStatus, publicRepoSnapshot } from "@/lib/server/github-evidence";
import { configuredRepos, repositoryName } from "@/lib/server/github-webhook";
import { throttle } from "@/lib/server/request-policy";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { currentWalletSession, sessionMutationError } from "@/lib/server/session";
import { dbFirst, dbRows } from "@/lib/server/storage";
import {
  listGitHubSubscriptions,
  saveEvidenceManifest,
  touchGitHubSubscription,
  upsertGitHubSubscription,
} from "@/lib/server/storage-ops";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

const subscribeInput = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("subscribe"),
    repository: z.string().regex(repositoryName),
    trackIssues: z.boolean().optional(),
    trackPrs: z.boolean().optional(),
    trackWorkflows: z.boolean().optional(),
    active: z.boolean().optional(),
  }),
  z.strictObject({
    action: z.literal("refresh"),
    repository: z.string().regex(repositoryName),
  }),
]);

export async function GET(request: Request) {
  if (throttle(request, "github-subs-read", 30)) return reply({ error: "GitHub integration status is rate limited." }, 429);
  const url = new URL(request.url);
  const repo = url.searchParams.get("repo")?.trim().toLowerCase() ?? "";
  if (repo && !repositoryName.test(repo)) return reply({ error: "Invalid public repository." }, 400);
  const wantSnapshot = url.searchParams.get("snapshot") === "1";

  try {
    const key = scope();
    const subscriptions = await listGitHubSubscriptions(key);
    const deliveries = await dbRows<{ repository: string; count: number; latest: number | null }>(
      `SELECT repository, COUNT(*) AS count, MAX(time) AS latest
       FROM github_events WHERE scope=? GROUP BY repository LIMIT 25`,
      key,
    );
    const snapshot = wantSnapshot && repo ? await publicRepoSnapshot(repo) : null;
    const webhookSecret = process.env.RUBRIC_GITHUB_WEBHOOK_SECRET?.trim() ?? "";

    return reply({
      configuredRepos: configuredRepos(),
      subscriptions,
      deliveries: deliveries.map((d) => ({
        repository: d.repository,
        count: Number(d.count),
        latest: d.latest === null ? null : Number(d.latest),
      })),
      health: {
        webhookSignatureVerification: webhookSecret.length >= 24 ? "configured" : "missing",
        configuredRepoCount: configuredRepos().length,
        evidenceTokenConfigured: Boolean(process.env.RUBRIC_GITHUB_EVIDENCE_TOKEN?.trim()),
        privateRepositories: privateRepoIntegrationStatus(),
      },
      snapshot,
    });
  } catch {
    return reply({ error: "GitHub subscriptions are unavailable." }, 502);
  }
}

export async function POST(request: Request) {
  const invalid = sessionMutationError(request);
  if (invalid) return reply({ error: "Use a same-origin JSON request." }, invalid);
  if (throttle(request, "github-subs-write", 15)) return reply({ error: "GitHub subscription requests are rate limited." }, 429);
  const body = await readBoundedJson(request, 2000);
  if (!body.ok) return reply({ error: "Invalid subscription payload." }, body.status);
  const parsed = subscribeInput.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Provide a valid public owner/repository action." }, 400);

  const session = await currentWalletSession(request);
  if (!session) return reply({ error: "Sign in with your wallet to manage repository subscriptions." }, 401);

  const key = scope();
  const repo = parsed.data.repository.trim().toLowerCase();

  try {
    const existing = await dbFirst<{ owner_wallet: string }>(
      "SELECT owner_wallet FROM github_subscriptions WHERE scope=? AND repository=?", key, repo);
    if (existing && existing.owner_wallet !== session.wallet)
      return reply({ error: "Only the subscription owner can change this subscription." }, 403);
    const snapshot = await publicRepoSnapshot(repo);
    if (parsed.data.action === "subscribe") {
      const saved = await upsertGitHubSubscription(key, {
        repository: repo,
        ownerWallet: session.wallet,
        trackIssues: parsed.data.trackIssues ?? true,
        trackPrs: parsed.data.trackPrs ?? true,
        trackWorkflows: parsed.data.trackWorkflows ?? true,
        active: parsed.data.active ?? true,
      });
      if (!saved) return reply({ error: "Subscription was claimed by another wallet." }, 409);
      return reply({ subscribed: true, snapshot }, 201);
    }

    // action === "refresh": compute deterministic digest of live public GitHub evidence & update subscription timestamp
    const digest = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
    await saveEvidenceManifest(key, {
      task: `github:${repo}`.slice(0, 64),
      evidenceId: digest,
      kind: "github",
      sha256: digest,
      evidenceType: "github",
      source: `https://github.com/${repo}`,
      adapterVersion: "rubric-github-snapshot/2",
      verificationPolicy: "rubric-evidence-v2",
      privacy: "public",
      availability: "observed",
      body: snapshot,
    });
    if (existing) await touchGitHubSubscription(key, repo);
    return reply({ refreshed: true, digest, snapshot });
  } catch {
    return reply({ error: "Public repository inspection failed." }, 502);
  }
}
