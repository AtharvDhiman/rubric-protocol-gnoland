import assert from "node:assert/strict";
import { onyxV24PanelId, onyxV24Realm } from "../lib/onyx-v24";
import { demoLinks } from "../lib/public-demo";
import { archiveTransactions, onyxOperations, onyxProofs, onyxTxURL, proofPath } from "../lib/onyx-proofs";
import { chromium, firefox } from "playwright";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { base64, bech32 } from "@scure/base";
import { parseBundle, verifyChainReference, transfers } from "../lib/proof";
import { canonicalBytes, signDoc } from "../lib/signed-review";

const origin = "https://rubric-protocol-gnoland.vercel.app";
const proofId = "c9290d29d5304349a18bd709e74a9262";
const publicReads = [
  "/api/v2/agents", "/api/v2/metrics?days=7", "/api/v2/podium", "/api/v2/recommendations",
  "/api/v2/github/events?repo=AtharvDhiman/rubric-protocol-gnoland",
  "/api/v2/quorum",
];
const privateReads = ["/api/v2/activity", "/api/v2/teams", "/api/v2/runs?id=" + proofId];
const pages = ["/", "/workbench", "/garage", "/evidence", "/workflows", "/activity", "/teams", "/telemetry",
  "/podium", "/developers", "/pit-wall", "/proof", "/proof/" + proofId, "/v24/circuit?view=create", "/v24/proof"];

const v24Proof = onyxProofs.find(item => item.version === "V24" && item.status === "SETTLED")!;
const v24Tools = ["workflows", "teams", "workbench", "activity", "verifiers", "podium", "developers",
  "garage", "safety-car", "evidence", "telemetry", "pit-wall"];
pages.push(...v24Tools.map(name => "/v24/" + name));
privateReads.push(...privateReads.map(path => path.replace("/api/v2/", "/api/v24/")));
publicReads.push(...publicReads.map(path => path.replace("/api/v2/", "/api/v24/")));

const headers = { Origin: origin, "Content-Type": "application/json" };
const response = await fetch(origin + "/api/circuit/health", { signal: AbortSignal.timeout(20000) });
const health = await response.json();
assert.equal(response.status, 200);
assert.equal(health.database, "connected");
assert.equal(health.network, "onyx-1");
assert.equal(health.callable, true);
assert.equal(health.realmStatus, "active");
assert.equal(health.realm + "/v24", onyxV24Realm);
const scoped = async (endpoint: string) => {
  const res = await fetch(origin + endpoint, { signal: AbortSignal.timeout(25000) });
  assert.equal(res.status, 200, endpoint);
  return res.json();
};
const [candidate, v24, original] = await Promise.all([
  scoped("/api/v24/circuit/health"),
  scoped("/api/v24/circuit?view=create"),
  scoped("/api/circuit?view=create"),
]);
assert.equal(candidate.realm, onyxV24Realm);
assert.equal(candidate.callable, true);
assert.equal(candidate.database, "connected");
assert.equal(v24.network.realm, onyxV24Realm);
assert.equal(original.network.realm, health.realm);
assert.equal(v24.config.verifier, original.config.verifier);
const retired = Boolean(v24.fundingError);
if (retired) {
  assert.match(v24.fundingError, /closed to new bounties/i);
  assert.match(original.fundingError, /closed to new bounties/i);
  const live = await scoped("/api/v25/circuit?view=create");
  assert.equal(live.network.realm, health.realm + "/v25");
  assert.equal(live.config.panelCommitSeconds, 300);
}
const v24Capabilities = await scoped("/api/v24/workflows");
assert.equal(v24Capabilities.network.realm, onyxV24Realm);
assert.equal(v24Capabilities.version, "rubric-workflow-v1");
assert.equal(v24Capabilities.quorumCapability, "rubric-quorum-v1");
const revision = onyxProofs.find(p => p.workflow?.route.startsWith("Revised work"))!;
const revisedTask = await scoped("/api/v24/circuit?id=" + revision.id);
assert.deepEqual(revisedTask.receipts.map((r: { method: string }) => r.method),
  ["Seal", "SubmitWork", "RecordHold", "RequestRevision", "SubmitRevision", "RecordVerdict"]);
const featured = demoLinks(true).payout;
const timedPanel = "/v24/proof/" + onyxV24PanelId;
const shortPanel = "/v25/proof";
pages.push(featured, proofPath(revision), timedPanel, shortPanel);
const panelProof = parseBundle((await scoped("/api/v24/proof?id=" + onyxV24PanelId)).proof);
assert.ok(panelProof?.panel && panelProof.observedAt && panelProof.network.realm === onyxV24Realm);
const commits = panelProof.receipts.filter(row => row.method === "CommitPanelVote");
assert.ok(new Set(commits.map(r => r.signer)).size >= 2);
for (const row of commits) {
  const search = await scoped("/api/v24/proof?q=" + row.hash);
  assert.ok(search.tasks.some((task: { id: string }) => task.id === onyxV24PanelId));
}
const paid = parseBundle((await scoped("/api/v24/proof?id=" + v24Proof.id)).proof);
assert.ok(paid && paid.network.realm === onyxV24Realm && paid.task.worker);
const passport = await scoped("/api/v24/passport?wallet=" + paid.task.worker);
assert.equal(passport.passport.realm, onyxV24Realm);
assert.equal(passport.passport.wallet, paid.task.worker);
pages.push("/v24/passport/" + paid.task.worker);
const badge = await fetch(origin + "/api/v24/proof-badge?id=" + paid.task.id, { signal: AbortSignal.timeout(30000) });
assert.equal(badge.status, 200);
assert.match(badge.headers.get("content-type") ?? "", /image\/png/);
console.log("PASS live V24 and original Onyx network isolation");
const quorum = await fetch(origin + "/api/v2/quorum", { signal: AbortSignal.timeout(20000) }).then(r => r.json());
assert.equal(quorum.network.realm, health.realm);
assert.ok(quorum.version === null || quorum.version === "rubric-quorum-v1");
const localExample = parseBundle(await fetch(origin + "/examples/local-quorum-proof.json").then(r => r.json()));
assert.equal(localExample?.network.chainId, "dev");
assert.equal(localExample?.quorum?.threshold, 2);

for (const pathname of publicReads) {
  const result = await fetch(origin + pathname, { signal: AbortSignal.timeout(20000) });
  assert.equal(result.status, 200, pathname);
  assert.match(result.headers.get("content-type") ?? "", /application\/json/);
}

const bundle = parseBundle((await fetch(origin + "/api/proof?id=" + proofId).then(r => r.json())).proof);
assert.ok(bundle);
const confirmed = await fetch(origin + "/api/proof?id=" + proofId + "&verify=1").then(r => r.json());
assert.ok(verifyChainReference(bundle, confirmed.reference).verified);
assert.deepEqual(transfers(bundle), { fee: 2000, payout: 98000, refund: 0 });

for (const [engine, width] of [[chromium, 1440], [firefox, 390]] as const) {
  const browser = await engine.launch(engine === chromium ? { channel: "chrome" } : {});
  try {
    const context = await browser.newContext({ viewport: { width, height: 850 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", issue => errors.push(issue.message));
    for (const path of pages) {
      const result = await page.goto(origin + path, { waitUntil: "domcontentloaded" });
      assert.equal(result?.status(), 200, path);
      await page.locator("h1").first().waitFor();
      if (path === "/") {
        assert.equal(await page.getByRole("link", { name: "Inspect the Onyx payout" }).getAttribute("href"), featured);
      }
      if (path === "/v24/telemetry" || path === "/telemetry") {
        const base = path.startsWith("/v24/") ? "/v24" : "";
        assert.equal(await page.getByRole("link", { name: /Open verification monitor/ }).getAttribute("href"),
          base + "/circuit?view=monitor");
      }
      if (path === "/v24/proof") {
        assert.equal(await page.getByRole("link", { name: /Onyx reviewer panel/ }).getAttribute("href"), timedPanel);
      }
      if (path === "/v24/proof" || path === "/proof") {
        assert.equal(await page.getByRole("link", { name: /View panel payout/ }).getAttribute("href"), shortPanel);
      }
      if (path === shortPanel) {
        const timeline = page.getByRole("region", { name: "Five-minute vote timeline" });
        const times = await timeline.locator("time").evaluateAll(nodes => nodes.map(node =>
          Date.parse(node.getAttribute("datetime") ?? "")));
        // The realm computes commitUntil from the block's Unix time in whole seconds.
        assert.equal(times[1] / 1000 - Math.floor(times[0] / 1000), 300);
        assert.ok(times[2] >= times[1]);
        const url = await timeline.getByRole("link", { name: "Payout transaction" }).getAttribute("href");
        assert.match(url ?? "", /^https:\/\/rpc\.onyx\.testnets\.gno\.land\/tx\?hash=0x[0-9a-f]{64}$/i);
      }
      if (path === timedPanel) {
        const section = page.getByRole("region", { name: "Reviewer panel" });
        await section.getByText("Reviewer wallets and vote status").click();
        for (const row of commits) {
          await section.getByText(row.signer, { exact: true }).waitFor();
          await page.locator('a[href$="0x' + row.hash + '"]').first().waitFor({ state: "attached" });
        }
        if (panelProof.task.status === "DISPUTED" && panelProof.observedAt < panelProof.panel.revealUntil) {
          await section.getByText("12 hours", { exact: true }).waitFor();
          await section.getByRole("timer").waitFor();
          await section.getByRole("button", { name: "Refresh panel" }).click();
          await section.getByRole("button", { name: "Refresh panel" }).waitFor();
          assert.equal(await section.getByText(/Refresh failed/).count(), 0);
        }
      }
      if (path === featured || path === proofPath(revision) || path === timedPanel || path === shortPanel) {
        await page.getByRole("button", { name: "Verify proof", exact: true }).click();
        await page.getByText(/Proof matches confirmed chain records/).first().waitFor({ timeout: 45000 });
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + " horizontal overflow");
      if (path.startsWith("/v24/")) {
        const exits = await page.locator("header.topbar a, footer.site-footer a").evaluateAll(links =>
          links.map(a => a.getAttribute("href") ?? "").filter(h => h.startsWith("/") && h !== "/" && !h.startsWith("/v24/")));
        assert.deepEqual(exits, [], path + " crossed into legacy navigation");
      }
      if (path === "/v24/workflows") await page.getByRole("heading", { name: retired ? "Manage existing work" : "Fund a workflow" }).waitFor();
      if (path === "/v24/circuit?view=create") await page.locator(retired ?
        'main a[href="/v25/circuit?view=create"]' : 'main a[href="/v24/workflows"]').first().waitFor();
      if (path === "/proof" || path === "/v24/proof") {
        await page.getByText("Reading proof records", { exact: false }).waitFor({ state: "hidden" });
        const archive = page.locator("#onyx");
        await archive.getByRole("heading", { name: "Onyx testnet proofs" }).waitFor();
        const hrefs = await archive.locator("a[href]").evaluateAll(links => links.map(a => a.getAttribute("href")));
        const receipts = [...onyxProofs.flatMap(archiveTransactions), ...onyxOperations];
        assert.deepEqual(new Set(hrefs), new Set([...onyxProofs.map(proofPath), ...receipts.map(onyxTxURL)]));
        assert.equal(await archive.locator("li").count(), receipts.length);
        for (const record of onyxProofs.filter(p => p.workflow)) {
          const card = archive.locator("article").filter({ has: page.locator('a[href="' + proofPath(record) + '"]') });
          await card.getByText(record.workflow!.route, { exact: false }).waitFor();
          for (const part of record.workflow!.shares ?? []) {
            assert.ok((await card.textContent())?.includes(part.amount.toLocaleString("en-US") + " ugnot → " + part.wallet));
          }
        }
        const target = onyxProofs.find(p => p.version === (path === "/proof" ? "V24" : "V1"))!;
        const hash = target.receipts.at(-1)!.hash;
        await page.getByLabel("Bounty title, ID, wallet or hash").fill("0x" + hash);
        await page.getByRole("button", { name: "Search", exact: true }).click();
        await archive.locator('li[data-match="true"]').getByText(hash).waitFor();
        assert.equal(new URL(page.url()).searchParams.get("search"), "0x" + hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await archive.locator('li[data-match="true"]').getByText(hash).waitFor();
        await page.getByText("Reading proof records", { exact: false }).waitFor({ state: "hidden" });
        assert.equal(await archive.locator("article").count(), 1);
        assert.equal(await archive.locator("article a[href^='/']").getAttribute("href"), proofPath(target));
        await page.getByRole("button", { name: "Show all" }).click();
        await archive.locator("article").nth(onyxProofs.length - 1).waitFor();
        assert.equal(new URL(page.url()).searchParams.has("search"), false);
      }
    }
    await page.goto(origin + "/proof", { waitUntil: "domcontentloaded" });
    await page.getByText("Reading proof records", { exact: false }).waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Load a local quorum example" }).click();
    await page.getByText("The supplied quorum commitments match.").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "imported quorum proof overflow");
    assert.deepEqual(errors, []);
    for (const pathname of privateReads) assert.equal((await context.request.get(origin + pathname)).status(), 401, pathname);
    if (engine === chromium && !process.argv.includes("--read-only")) {
      const key = secp256k1.utils.randomSecretKey();
      const pub = secp256k1.getPublicKey(key);
      const wallet = bech32.encode("g", bech32.toWords(ripemd160(sha256(pub))));
      async function login(prefix: string, realm: string, suffix: string) {
        const api = origin + prefix + "/session";
        const challenge = await (await context.request.post(api, { headers, data: { action: "challenge", wallet } })).json();
        assert.ok(challenge.data.includes("Realm " + realm + " |"));
        const signed = signDoc(health.network, origin, wallet, challenge.data, challenge.purpose);
        const proof = {
          signed, signature: {
            pubKey: { typeUrl: "/tm.PubKeySecp256k1", value: base64.encode(pub) },
            signature: base64.encode(secp256k1.sign(canonicalBytes(signed), key)),
          },
        };
        const data = { action: "sign-in", wallet, nonce: challenge.nonce, expires: challenge.expires, proof };
        assert.equal((await context.request.post(api, { headers, data })).status(), 200);
        assert.equal((await context.request.post(api, { headers, data })).status(), 403);
        const cookie = (await context.cookies()).find(entry => entry.name === "__Host-rubric_session" + suffix);
        assert.ok(cookie?.secure && cookie.httpOnly && cookie.sameSite === "Strict");
        assert.equal((await context.request.get(origin + prefix + "/activity")).status(), 200);
        assert.equal((await context.request.get(origin + prefix + "/runs?id=" + proofId)).status(), 404);
      }
      async function logout(prefix: string) {
        const res = await context.request.post(origin + prefix + "/session", { headers, data: { action: "sign-out" } });
        assert.equal(res.status(), 200);
        assert.equal((await context.request.get(origin + prefix + "/activity")).status(), 401);
      }
      try {
        await login("/api/v2", health.realm, "");
        assert.equal((await context.request.get(origin + "/api/v24/activity")).status(), 401);
        try { await login("/api/v24", onyxV24Realm, "_v24"); }
        finally { await logout("/api/v24"); }
        assert.equal((await context.request.get(origin + "/api/v2/activity")).status(), 200);
      } finally { await logout("/api/v2"); }
      console.log("PASS isolated V1 and V24 web sessions and replay rejection");
    }
    console.log(`PASS live ${engine.name()} at ${width}px, public API, hosted routes and private access checks`);
  } finally {
    await browser.close();
  }
}
console.log("PASS confirmed existing Onyx proof and connected production database");
