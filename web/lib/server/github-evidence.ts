import * as z from "zod";
import type { ClauseRuling } from "../verifier";

const repository = "[a-zA-Z0-9_.-]{1,100}/[a-zA-Z0-9_.-]{1,100}";
const rulePattern = new RegExp(
  `^GitHub (merged pull request|closes issue|passing checks|changed file|pinned pull head|pull adds|pull includes commit): (${repository})(?:[# ](.+))?$`,
);
const refPattern = new RegExp(
  `^GitHub pull request: https://github\\.com/(${repository})/pull/([1-9][0-9]{0,8})$`,
  "m",
);
const repositoryRule = new RegExp(`^GitHub repository (at commit|file): (${repository})(?: (.+))?$`);
const commitReference = new RegExp(`^GitHub repository: https://github\\.com/(${repository})/tree/([a-f0-9]{40})$`, "m");
const releaseRule = new RegExp(`^GitHub release: (${repository}) ([A-Za-z0-9_.-]{1,64})$`);
const artifactRule = new RegExp(`^GitHub workflow artifact: (${repository}) ([A-Za-z0-9_.-]{1,90})$`);
const workflowReference = new RegExp(`^GitHub workflow: https://github\\.com/(${repository})/actions/runs/([1-9][0-9]{0,15})$`, "m");
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const issueReference = new RegExp("^https://github\\.com/(" + repository + ")/issues/([1-9][0-9]{0,8})$");
const pullSchema = z.object({
  merged: z.boolean(),
  merge_commit_sha: sha.nullable(),
  head: z.object({ sha }),
  changed_files: z.number().int().nonnegative(),
  commits: z.number().int().nonnegative().optional(),
});
const pullFiles = z.array(z.object({
  filename: z.string().max(500), additions: z.number().int().nonnegative().optional(), patch: z.string().optional(),
})).max(30);

function addedLines(patch: string) {
  const diff = patch.split("\n");
  if (!diff[0]?.startsWith("@@ ")) return null;
  const rows: string[] = [];
  for (const line of diff) {
    if (line.startsWith("+")) rows.push(line.slice(1));
    else if (line !== "" && !/^(?:@@ |[ \-\\])/.test(line)) return null;
  }
  return rows;
}

async function readGitHub<T>(path: string, schema: z.ZodType<T>, fetcher: typeof fetch, token?: string) {
  const response = await fetcher("https://api.github.com" + path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    headers: {
      accept: "application/vnd.github+json", "user-agent": "Rubric-Proof-Circuit",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
  });
  if (!response.ok || !response.body) throw new Error("GitHub evidence unavailable.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf8", { fatal: true });
  let raw = "",
    size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 320_000) throw new Error("GitHub response exceeds proof limit.");
      raw += decoder.decode(value, { stream: true });
    }
    return schema.parse(JSON.parse(raw + decoder.decode()));
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

const visibility = z.object({ full_name: z.string(), visibility: z.literal("public"), private: z.literal(false) });

async function publicGitHub<T>(path: string, schema: z.ZodType<T>, fetcher: typeof fetch) {
  const token = process.env.RUBRIC_GITHUB_EVIDENCE_TOKEN?.trim();
  const name = new RegExp("^/repos/(" + repository + ")/").exec(path)?.[1]?.toLowerCase();
  const allowed = process.env.RUBRIC_GITHUB_EVIDENCE_REPOS?.toLowerCase().split(",").map(item => item.trim());
  if (!token || !name || !allowed?.includes(name)) return readGitHub(path, schema, fetcher);
  const confirmPublic = async () => {
    const repo = await readGitHub("/repos/" + name, visibility, fetcher, token);
    if (repo.full_name.toLowerCase() !== name) throw new Error("GitHub repository identity changed.");
  };
  await confirmPublic();
  const evidence = await readGitHub(path, schema, fetcher, token);
  await confirmPublic();
  return evidence;
}

export async function publicIssue(reference: string, fetcher = fetch) {
  const matched = issueReference.exec(reference);
  if (!matched || matched[1].split("/").some(part => part === "." || part === "..")) return null;
  const issue = await publicGitHub("/repos/" + matched[1] + "/issues/" + matched[2], z.object({
    title: z.string(),
    body: z.string().nullable(),
    state: z.enum(["open", "closed"]),
    number: z.number().int(),
    pull_request: z.unknown().optional(),
  }), fetcher);
  if (issue.pull_request || issue.number !== Number(matched[2])) return null;
  return { title: issue.title.slice(0, 120), description: (issue.body ?? "").slice(0, 1400),
    repository: matched[1], number: issue.number, state: issue.state };
}

/** Report private repository integration readiness and security boundary status. */
export function privateRepoIntegrationStatus() {
  const appId = Boolean(process.env.RUBRIC_GITHUB_APP_ID?.trim());
  const installation = Boolean(process.env.RUBRIC_GITHUB_APP_PRIVATE_KEY?.trim());
  if (appId && installation) {
    return {
      supported: false,
      status: "restricted" as const,
      reason: "GitHub App credentials detected; private evidence access remains isolated from public proofs unless scoped private ACL policies are enabled.",
    };
  }
  return {
    supported: false,
    status: "externally_blocked" as const,
    reason: "Private repository support requires an owner-authorized least-privilege GitHub App installation and explicit user consent before external AI processing. Public repositories remain active.",
  };
}

/** Fetch a bounded snapshot of recent public issues, pull requests, and workflow runs for a verified public repo. */
export async function publicRepoSnapshot(repoInput: string, fetcher = fetch) {
  const repo = repoInput.trim().toLowerCase();
  if (!new RegExp(`^${repository}$`).test(repo) || repo.split("/").some((p) => p === "." || p === "..")) {
    throw new Error("Enter a valid public owner/repository reference.");
  }
  const repoMeta = await readGitHub(`/repos/${repo}`, visibility, fetcher);
  if (repoMeta.private || repoMeta.visibility !== "public" || repoMeta.full_name.toLowerCase() !== repo) {
    throw new Error("Repository is not verified public.");
  }
  const [issues, pulls, runs] = await Promise.all([
    readGitHub(
      `/repos/${repo}/issues?state=open&per_page=8`,
      z.array(z.object({
        number: z.number().int(),
        title: z.string(),
        state: z.string(),
        html_url: z.string(),
        pull_request: z.unknown().optional(),
        updated_at: z.string().optional(),
      })).max(8),
      fetcher,
    ).catch(() => []),
    readGitHub(
      `/repos/${repo}/pulls?state=open&per_page=8`,
      z.array(z.object({
        number: z.number().int(),
        title: z.string(),
        state: z.string(),
        html_url: z.string(),
        head: z.object({ sha: sha.optional() }).optional(),
        updated_at: z.string().optional(),
      })).max(8),
      fetcher,
    ).catch(() => []),
    readGitHub(
      `/repos/${repo}/actions/runs?per_page=6`,
      z.object({
        workflow_runs: z.array(z.object({
          id: z.number().int(),
          name: z.string().nullable().optional(),
          status: z.string().nullable().optional(),
          conclusion: z.string().nullable().optional(),
          html_url: z.string(),
          head_sha: z.string().optional(),
          updated_at: z.string().optional(),
        })).max(6),
      }),
      fetcher,
    ).catch(() => ({ workflow_runs: [] })),
  ]);
  return {
    repository: repo,
    visibility: "public" as const,
    capturedAt: new Date().toISOString(),
    issues: issues.filter((i) => !i.pull_request).slice(0, 6).map((i) => ({
      number: i.number, title: i.title.slice(0, 120), state: i.state, url: i.html_url, updatedAt: i.updated_at ?? "",
    })),
    pulls: pulls.slice(0, 6).map((p) => ({
      number: p.number, title: p.title.slice(0, 120), state: p.state, url: p.html_url, sha: p.head?.sha ?? "", updatedAt: p.updated_at ?? "",
    })),
    workflowRuns: runs.workflow_runs.slice(0, 6).map((w) => ({
      id: w.id, name: (w.name ?? "workflow").slice(0, 80), status: w.status ?? "unknown",
      conclusion: w.conclusion ?? null, url: w.html_url, sha: w.head_sha ?? "", updatedAt: w.updated_at ?? "",
    })),
  };
}

export async function githubCriteria(clauses: string[], submission: string, fetcher = fetch) {
  const sealedRepositoryRules = clauses.map((clause, index) => ({ index, rule: repositoryRule.exec(clause) }));
  const matches = clauses
    .map((clause, index) => ({ index, rule: rulePattern.exec(clause) }))
    .filter(({ rule }) => rule !== null);
  const reference = refPattern.exec(submission);
  const result = new Map<number, ClauseRuling>();
  const set = (index: number, status: "pass" | "fail" | "uncertain", reason: string, source?: string) => {
    result.set(index, {
      index,
      passed: status === "pass",
      status,
      confidence: status === "uncertain" ? 0 : 100,
      evidence: source ?? "",
      reason,
      missing: status === "pass" ? "" : reason,
      improvement:
        status === "pass" ? "" : "Provide a public GitHub pull request with independently visible evidence.",
    });
  };
  const pinned = commitReference.exec(submission);
  const run = workflowReference.exec(submission);
  for (const [index, clause] of clauses.entries()) {
    const release = releaseRule.exec(clause);
    const artifact = artifactRule.exec(clause);
    if (index > 7 || !release && !artifact) continue;
    const rule = (release ?? artifact)!;
    if (rule[1].split("/").some(part => part === "." || part === "..") || [".", ".."].includes(rule[2])) continue;
    const base = "/repos/" + rule[1];
    try {
      if (release) {
        const url = `https://github.com/${rule[1]}/releases/tag/${rule[2]}`;
        if (!submission.split(/\r?\n/).includes("GitHub release: " + url)) throw new Error();
        const item = await publicGitHub(base + "/releases/tags/" + encodeURIComponent(rule[2]),
          z.object({ draft: z.boolean(), tag_name: z.string() }), fetcher);
        if (item.draft || item.tag_name !== rule[2]) throw new Error();
        set(index, "pass", "GitHub confirms the exact published release tag.", url);
      } else {
        if (!run || run[1].toLowerCase() !== rule[1].toLowerCase()) throw new Error();
        const item = await publicGitHub(base + "/actions/runs/" + run[2] + "/artifacts?per_page=30",
          z.object({ artifacts: z.array(z.object({ expired: z.boolean(), name: z.string() })).max(30) }), fetcher);
        if (!item.artifacts.some(entry => entry.name === rule[2] && !entry.expired)) throw new Error();
        set(index, "pass", "GitHub confirms the named nonexpired artifact metadata.", `https://github.com/${rule[1]}/actions/runs/${run[2]}`);
      }
    } catch { set(index, "uncertain", "The public release or workflow artifact metadata could not be confirmed."); }
  }
  let verifiedCommit: Promise<{ sha: string }> | undefined;
  for (const { index, rule } of sealedRepositoryRules) {
    if (!rule) continue;
    if (!pinned || pinned[1].toLowerCase() !== rule[2].toLowerCase() ||
        pinned[1].split("/").some(part => part === "." || part === "..")) {
      set(index, "uncertain", "Supply the sealed public repository with a full commit SHA.");
      continue;
    }
    const base = "/repos/" + pinned[1];
    try {
      verifiedCommit ??= publicGitHub(base + "/commits/" + pinned[2], z.object({ sha }), fetcher);
      if ((await verifiedCommit).sha !== pinned[2]) throw new Error("Unexpected commit.");
      const evidence = `https://github.com/${pinned[1]}/tree/${pinned[2]}`;
      if (rule[1] === "at commit") {
        set(index, "pass", "GitHub confirmed this public commit in the sealed repository.", evidence);
      } else {
        const file = rule[3] ?? "";
        const parts = file.split("/");
        if (file.length > 250 || parts.some(part => !part || part === "." || part === ".." || /[\\\x00-\x1f]/.test(part)))
          throw new Error("Invalid repository file path.");
        const inspected = await publicGitHub(
          base + "/contents/" + parts.map(encodeURIComponent).join("/") + "?ref=" + pinned[2],
          z.object({ type: z.literal("file"), path: z.string().max(250) }),
          fetcher,
        );
        if (inspected.path !== file) throw new Error("Unexpected repository file.");
        set(index, "pass", "GitHub confirms the sealed file at the evaluated commit.",
          `https://github.com/${pinned[1]}/blob/${pinned[2]}/${parts.map(encodeURIComponent).join("/")}`);
      }
    } catch {
      set(index, "uncertain", "GitHub did not confirm this repository evidence at the pinned commit.");
    }
  }
  if (!matches.length) return result;
  if (!reference || reference[1].split("/").some((part) => part === "." || part === "..")) {
    matches.forEach(({ index }) =>
      set(index, "uncertain", "No canonical public GitHub pull request reference was supplied."),
    );
    return result;
  }
  const repo = reference[1].toLowerCase();
  const base = "/repos/" + repo;
  const pr = base + "/pulls/" + reference[2];
  const pins = [...submission.matchAll(/^GitHub pull head: ([a-f0-9]{40})$/gm)];
  const pin = pins.length === 1 ? pins[0][1] : undefined;
  const suppliedPin = /^GitHub pull head:/m.test(submission);
  const readPull = () => publicGitHub(pr, pullSchema, fetcher);
  let details: z.infer<typeof pullSchema> | undefined;
  let checks:
    | Promise<{ total_count: number; check_runs: { status: string; conclusion: string | null }[] }>
    | undefined;
  let files: Promise<z.infer<typeof pullFiles>> | undefined;
  const readFiles = () => (files ??= publicGitHub(pr + "/files?per_page=30", pullFiles, fetcher));
  let commits: Promise<{ sha: string }[]> | undefined;
  const unchanged = async () => (await readPull()).head.sha === pin;
  for (const { index, rule } of matches) {
    if (!rule || rule[2].toLowerCase() !== repo) {
      set(index, "uncertain", "The supplied pull request is outside the sealed repository.");
      continue;
    }
    try {
      details ??= await readPull();
      if (suppliedPin && (!pin || details.head.sha !== pin)) {
        set(index, "uncertain", "The pull request head differs from the single submitted full SHA.");
        continue;
      }
      switch (rule[1]) {
        case "pinned pull head":
          set(index, pin && !rule[3] ? "pass" : "uncertain",
            pin && !rule[3] ? "GitHub confirms the current head equals the submitted immutable SHA." :
              "Include a single GitHub pull head line with the full SHA.", pin);
          break;
        case "pull adds": {
          const match = /^(.{1,250}) :: (.{1,400})$/.exec(rule[3] ?? "");
          if (!pin || !match) throw new Error("A pinned head, path and exact line are required.");
          const page = await readFiles();
          const file = page.find(entry => entry.filename === match[1]);
          if (!await unchanged()) throw new Error("The pull request head changed during inspection.");
          const added = file?.patch === undefined ? null : addedLines(file.patch);
          const complete = added !== null && added.length === file?.additions;
          const found = complete && added.includes(match[2]);
          set(index, found ? "pass" : complete || !file && page.length === details.changed_files ? "fail" : "uncertain",
            found ? "The pinned diff adds the exact sealed line." :
              "The exact line was absent or GitHub did not provide a complete patch.", pin);
          break;
        }
        case "pull includes commit": {
          if (!pin || !sha.safeParse(rule[3]).success) throw new Error("A pinned head and full commit SHA are required.");
          commits ??= publicGitHub(pr + "/commits?per_page=30", z.array(z.object({ sha })).max(30), fetcher);
          const page = await commits;
          if (!await unchanged()) throw new Error("The pull request head changed during inspection.");
          const found = page.some(entry => entry.sha === rule[3]);
          set(index, found ? "pass" : page.length === details.commits ? "fail" : "uncertain",
            found ? "GitHub confirms the commit in the pinned pull request history." :
              "The commit was absent or the pull request history exceeded the inspection limit.", pin);
          break;
        }
        case "merged pull request":
          set(
            index,
            details.merged ? "pass" : "fail",
            details.merged
              ? "GitHub confirms this pull request was merged."
              : "GitHub reports the pull request is not merged.",
            details.merge_commit_sha ?? details.head.sha,
          );
          break;
        case "passing checks": {
          checks ??= publicGitHub(
            base + "/commits/" + details.head.sha + "/check-runs?per_page=30",
            z.object({
              total_count: z.number(),
              check_runs: z.array(z.object({ status: z.string(), conclusion: z.string().nullable() })).max(30),
            }),
            fetcher,
          );
          const page = await checks;
          const full =
            page.total_count === page.check_runs.length &&
            page.total_count > 0 &&
            page.check_runs.every((check) => check.status === "completed");
          set(
            index,
            full
              ? page.check_runs.every((check) => check.conclusion === "success")
                ? "pass"
                : "fail"
              : "uncertain",
            full
              ? "GitHub provided completed checks for the pull request head."
              : "A complete set of finished check runs is unavailable.",
            details.head.sha,
          );
          break;
        }
        case "changed file": {
          const page = await readFiles();
          if (pin && !await unchanged()) throw new Error("The pull request head changed during inspection.");
          const file = page.find((file) => file.filename === rule[3]);
          set(
            index,
            file ? "pass" : page.length === details.changed_files ? "fail" : "uncertain",
            file
              ? "GitHub confirms the exact path appears in the pull request diff."
              : "The sealed path was absent from the available changed files.",
            file?.filename,
          );
          break;
        }
        case "closes issue": {
          if (!/^[1-9][0-9]{0,8}$/.test(rule[3] ?? "") || !details.merged || !details.merge_commit_sha) {
            set(index, "uncertain", "A merged pull request and exact issue number are required.");
            break;
          }
          const events = await publicGitHub(
            base + "/issues/" + rule[3] + "/timeline?per_page=30",
            z.array(z.object({ event: z.string(), commit_id: sha.nullable().optional() })).max(30),
            fetcher,
          );
          const closed = events.some(
            (event) => event.event === "closed" && event.commit_id === details?.merge_commit_sha,
          );
          set(
            index,
            closed ? "pass" : "uncertain",
            closed
              ? "The issue closure event matches the pull request merge commit."
              : "A matching GitHub issue closure event could not be confirmed.",
            details.merge_commit_sha,
          );
        }
      }
    } catch {
      set(
        index,
        "uncertain",
        "GitHub did not provide independently verifiable public evidence within the request limits.",
      );
    }
  }
  return result;
}
