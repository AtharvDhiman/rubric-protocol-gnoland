import * as z from "zod";
import type { ClauseRuling } from "../verifier";

const repository = "[a-zA-Z0-9_.-]{1,100}/[a-zA-Z0-9_.-]{1,100}";
const rulePattern = new RegExp(
  `^GitHub (merged pull request|closes issue|passing checks|changed file): (${repository})(?:[# ](.+))?$`,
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
});

async function publicGitHub<T>(path: string, schema: z.ZodType<T>, fetcher: typeof fetch) {
  const response = await fetcher("https://api.github.com" + path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    headers: { accept: "application/vnd.github+json", "user-agent": "Rubric-Proof-Circuit" },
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
  let details: z.infer<typeof pullSchema> | undefined;
  let checks:
    | Promise<{ total_count: number; check_runs: { status: string; conclusion: string | null }[] }>
    | undefined;
  let files: Promise<{ filename: string }[]> | undefined;
  for (const { index, rule } of matches) {
    if (!rule || rule[2].toLowerCase() !== repo) {
      set(index, "uncertain", "The supplied pull request is outside the sealed repository.");
      continue;
    }
    try {
      details ??= await publicGitHub(pr, pullSchema, fetcher);
      switch (rule[1]) {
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
          files ??= publicGitHub(
            pr + "/files?per_page=30",
            z.array(z.object({ filename: z.string().max(500) })).max(30),
            fetcher,
          );
          const page = await files;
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
