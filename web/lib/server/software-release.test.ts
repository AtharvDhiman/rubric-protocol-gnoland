import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  claimWalletChallenge, contributorLeaderboard, indexTask, issueWalletChallenge, listAgentProfiles,
  listNotifications, markNotificationRead, recentVerificationRuns, reputation, saveAgentProfile,
  startVerificationRun, storeGitHubEvent, storeNotifications, verificationMetrics, walletSession,
  completeVerificationRun, revokeWalletSession, teamContributions,
  acceptTeamMembership, createTeam, inviteTeamMember, leaveTeam, listTeams, removeTeamMember,
} from "./storage";
import { tracksDelivery, verifyGitHubDelivery } from "./github-webhook";
import { artifactManifest, checkCsvCriterion, parseCsv, readJsonPointer } from "../artifact-data";
import { hashRubricHex } from "../hash";
import { runVerification } from "./verification-policy";
import type { Task } from "../circuit";
import { checkJsonCriterion } from "../v2-evidence";
import { addPackageCreator } from "./gno-evidence";
import { candidateNotices, defaultActivityPreferences } from "../activity";
import type { Workflow } from "../workflow";

const a = "g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm";
const b = "g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0";
const c = "g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j";
const testScope = "test:release:" + crypto.randomUUID();
const id = "a".repeat(32);

beforeAll(() => {
  if (process.env.RUBRIC_TEST_POSTGRES !== "1") {
    vi.stubEnv("RUBRIC_DB_PATH", ":memory:");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
  }
  vi.stubEnv("VERCEL", "0");
});

describe("software release boundaries", () => {
  it("enforces exactly one challenge claim, correct origin and scope, and session revocation", async () => {
    const domain = "https://circuit.example";
    const challengeExpiry = Date.now() + 30000;
    const sessionExpiry = Date.now() + 100000;
    const digest = "f".repeat(64);
    const nonce = await issueWalletChallenge(testScope, domain, a, challengeExpiry);
    expect(await claimWalletChallenge(testScope, nonce, "https://another.example", a, challengeExpiry, digest, sessionExpiry)).toBe(0);
    const both = await Promise.all([1, 2].map(() => claimWalletChallenge(testScope, nonce, domain, a, challengeExpiry, digest, sessionExpiry)));
    expect(both.sort()).toEqual([0, 1]);
    expect(await walletSession(testScope, domain, digest)).toEqual({ wallet: a, expires_at: sessionExpiry });
    expect(await walletSession(testScope + "-other", domain, digest)).toBeUndefined();
    await revokeWalletSession(testScope, domain, digest);
    expect(await walletSession(testScope, domain, digest)).toBeUndefined();
  });

  it("keeps notification ownership and first read timestamp across concurrent retries", async () => {
    expect(await storeNotifications(testScope, a, [{ task: id, kind: "settlement" }])).toBe(1);
    const notice = id + ":settlement";
    expect(await storeNotifications(testScope, a, [{ task: id, kind: "settlement" }])).toBe(0);
    expect(await markNotificationRead(testScope, b, notice)).toBe(0);
    expect((await listNotifications(testScope, b)).entries).toEqual([]);
    await markNotificationRead(testScope, a, notice);
    const original = (await listNotifications(testScope, a)).entries[0].read_at;
    await markNotificationRead(testScope, a, notice);
    expect(original).toBeTruthy();
    expect((await listNotifications(testScope, a)).entries[0].read_at).toBe(original);
  });

  it("filters profiles by availability and matches exact team micro-GNOT and category in standings", async () => {
    await saveAgentProfile(testScope, a, {
      name: "Bounded reviewer", description: "Local test fixture", skills: ["Review"], capabilities: ["CSV"],
      categories: ["Verification"], available: true,
    });
    expect((await listAgentProfiles(testScope, "", "Verification", true)).entries.map(profile => profile.wallet)).toEqual([a]);
    expect((await listAgentProfiles(testScope, "", "Code", false)).entries).toEqual([]);
    const base: Task = {
      id, poster: a, worker: b, signer: "", rubricHash: "b".repeat(64), submissionHash: "c".repeat(64),
      holdHash: "", verdictHash: "d".repeat(64), amount: 1000001, deadline: 1798300000, decidedAt: 1798200000,
      confidence: 100, status: "SETTLED", method: "ai", participation: "team",
      teamShares: [{ wallet: b, amount: 490001 }, { wallet: c, amount: 490000 }],
    };
    await indexTask(testScope, base, "Code");
    expect(await reputation(testScope, b)).toMatchObject({ paid: 1, gnot: 490001, skills: [{ category: "Code", paid: 1 }] });
    expect(await teamContributions(testScope, c)).toEqual([{ id, reward: 490000 }]);
    expect(await contributorLeaderboard(testScope, "Code")).toMatchObject([{ wallet: c, gnot: 490000 }, { wallet: b, gnot: 490001 }]);
    expect(await contributorLeaderboard(testScope, "Content")).toEqual([]);
  });

  it("keeps durable verification metadata and reports contradictory criteria without model calls", async () => {
    const rubric = { title: "Conflict", clauses: ["JSON field: status = true", "JSON field: status = false"] };
    const decision = await runVerification(rubric, { content: '{"status":true}', workerAddress: b },
      { ask: async () => { throw new Error("Model must not run"); } });
    expect(decision.outcome).toBe("needs_manual_review");
    expect(decision.published.trace?.criteria.map(item => item.state)).toEqual(["uncertain", "uncertain"]);
    const run = await startVerificationRun(testScope, id, hashRubricHex(rubric), "c".repeat(64), "test-policy", 2);
    expect((await recentVerificationRuns(testScope, id))[0]).toMatchObject({ id: run, outcome: null, attempt: 2 });
    await completeVerificationRun(testScope, run, { outcome: decision.outcome, model: decision.model, trace: decision.published.trace });
    expect((await recentVerificationRuns(testScope, id))[0].result?.trace?.findings?.length).toBeGreaterThan(3);
    expect(await verificationMetrics(testScope, 0)).toMatchObject([{ count: 1, outcome: "needs_manual_review" }]);
  });

  it("checks signed issue payloads against the enabled notification channels", () => {
    const secret = crypto.randomUUID();
    const body = Buffer.from(JSON.stringify({ action: "opened", repository: { full_name: "Example/Test", private: false }, issue: { number: 7 } }));
    const headers = new Headers({ "x-github-delivery": crypto.randomUUID(), "x-github-event": "issues",
      "x-hub-signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex") });
    expect(verifyGitHubDelivery(body, headers, secret)?.resource).toBe("https://github.com/example/test/issues/7");
    headers.set("x-github-event", "pull_request");
    expect(verifyGitHubDelivery(body, headers, secret)).toBeNull();
    const sub = { active: true, trackIssues: true, trackPrs: false, trackWorkflows: true };
    expect(tracksDelivery(sub, "issues")).toBe(true);
    expect(tracksDelivery(sub, "pull_request")).toBe(false);
    expect(tracksDelivery(sub, "workflow_run")).toBe(true);
    expect(tracksDelivery({ ...sub, active: false }, "issues")).toBe(false);
  });

  it("verifies raw GitHub deliveries and ignores body replay with a changed delivery header", async () => {
    const secret = "only-a-local-release-test-key";
    const body = Buffer.from(JSON.stringify({ action: "closed", repository: { full_name: "rubric/circuit", private: false }, pull_request: { number: 2 } }));
    const headers = new Headers({
      "x-github-delivery": crypto.randomUUID(), "x-github-event": "pull_request",
      "x-hub-signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex"),
    });
    const event = verifyGitHubDelivery(body, headers, secret);
    expect(event).not.toBeNull();
    expect(verifyGitHubDelivery(Buffer.concat([body, Buffer.from(" ")]), headers, secret)).toBeNull();
    expect(await storeGitHubEvent(testScope, event!)).toBe(1);
    expect(await storeGitHubEvent(testScope, { ...event!, delivery: crypto.randomUUID() })).toBe(0);
  });

  it("permits only the inviter and invited wallet to change team membership", async () => {
    const team = await createTeam(testScope, a, "Evidence engineers", ["CSV"]);
    expect(team).toBeTruthy();
    expect(await inviteTeamMember(testScope, team!, c, b)).toBe(0);
    const retries = await Promise.all([1, 2].map(() => inviteTeamMember(testScope, team!, a, b)));
    expect(retries.sort()).toEqual([0, 1]);
    expect(await listTeams(testScope, c)).toEqual([]);
    expect(await acceptTeamMembership(testScope, team!, c)).toBe(0);
    expect((await listTeams(testScope, b))[0].role).toBe("invited");
    expect(await acceptTeamMembership(testScope, team!, b)).toBe(1);
    expect((await listTeams(testScope, b))[0].role).toBe("active");
    expect(await removeTeamMember(testScope, team!, c, b)).toBe(0);
    expect(await leaveTeam(testScope, team!, b)).toBe(1);
    expect(await listTeams(testScope, b)).toEqual([]);
  });

  it("handles quoted CSV and exact JSON pointer lookups without treating evidence as executable content", () => {
    const csv = 'item,value\r\n"aa,aa","2"\r\nb,3\r\n';
    expect(parseCsv(csv).rows).toEqual([["aa,aa", "2"], ["b", "3"]]);
    expect(checkCsvCriterion("CSV range: value 0 to 4", csv).status).toBe("pass");
    expect(checkCsvCriterion("CSV unique: item", "item\na\na").status).toBe("fail");
    expect(checkCsvCriterion("CSV columns: item", 'item\n"a"x').status).toBe("uncertain");
    expect(readJsonPointer({ a: { "b/c": [42] } }, "/a/b~1c/0")).toBe(42);
    expect(readJsonPointer({ a: [1] }, "/a/length")).toBeUndefined();
    expect(checkJsonCriterion("JSON value: /data/total >= 3", '{"data":{"total":5}}').status).toBe("pass");
    expect(checkJsonCriterion("JSON array: /items at least 2 elements", '{"items":[1]}').status).toBe("fail");
    expect(checkJsonCriterion("JSON property: /a/b required", '{"a":{"b":0,"b":1}}').status).toBe("uncertain");
    expect(artifactManifest("local.csv", Buffer.from(csv)).findings[0]).toEqual({ label: "Data rows", value: 2 });
  });

  it("binds a package deployment to its typed transaction fields", () => {
    const field = (tag: number, value: string | Buffer) => {
      const bytes = Buffer.from(value);
      if (bytes.length > 127) throw new Error("fixture requires short fields");
      return Buffer.concat([Buffer.from([tag * 8 + 2, bytes.length]), bytes]);
    };
    const name = "gno.land/r/demo/test";
    const memPackage = Buffer.concat([field(1, "test"), field(2, name)]);
    const message = Buffer.concat([field(1, a), field(2, memPackage)]);
    const tx = field(1, Buffer.concat([field(1, "/vm.m_addpkg"), field(2, message)]));
    expect(addPackageCreator(tx, name)).toBe(a);
    expect(addPackageCreator(tx, "gno.land/r/demo/other")).toBeNull();
    expect(() => addPackageCreator(tx.subarray(0, 5), name)).toThrow();
  });

  it("delivers reservation notices only to the selected wallet and expiration to its parties", () => {
    const task: Task = {
      id, poster: a, worker: "", signer: "", rubricHash: "b".repeat(64), submissionHash: "", holdHash: "", verdictHash: "",
      amount: 100000, deadline: 4000, decidedAt: 0, confidence: 0, status: "OPEN", method: "",
    };
    const workflow: Workflow = { mode: "invitation", selected: b, reservedUntil: 3000, accepted: true, revisionUntil: 0,
      reviewUntil: 4500, revisionReasons: "", maxRevisions: 0, applications: [], revisions: [], shares: [], teamAccepted: [] };
    expect(candidateNotices(task, workflow, null, c, defaultActivityPreferences, 2000)).toEqual([]);
    expect(candidateNotices(task, workflow, null, b, defaultActivityPreferences, 2000)).toEqual([{ task: id, kind: "assigned", instance: "3000" }]);
    expect(candidateNotices(task, workflow, null, a, defaultActivityPreferences, 3000)[0].kind).toBe("reservation_expired");
  });
});
