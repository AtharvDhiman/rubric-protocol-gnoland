import assert from "node:assert/strict";
import { chromium } from "playwright";

// Run against a deployed Onyx site. No extension, injected wallet or signed request.
const site = (process.env.RUBRIC_BROWSER_URL || "http://127.0.0.1:3278").replace(/\/$/, "");
const release = process.env.NEXT_PUBLIC_RUBRIC_ONYX_RELEASE || "paused";
assert.ok(["paused", "v25"].includes(release), "Expected paused or v25 as the Onyx release");
const deployer = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";
const legacy = "gno.land/r/" + deployer + "/proofcircuit";
const historical = [
  ["", "c9290d29d5304349a18bd709e74a9262"],
  ["/v24", "a42395a0b7c94dcd8500fcd9613397c6"],
];
const longPanel = "e9a499ab4a696b75b8ef3d2fb387c47b";
const fastPanel = "b72bec1d95ccd352981d48041568cbb5";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ baseURL: site, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", route => {
    const request = route.request();
    if (["GET", "HEAD", "OPTIONS"].includes(request.method())) return route.continue();
    errors.push("Unexpected write attempt " + request.method() + " " + new URL(request.url()).pathname);
    return route.abort();
  });
  // Exercise the pre-hydration HTML independently of machine and network speed.
  // The hydrated pages below must then accept both fields and transfer them intact.
  const initial = await browser.newPage({ baseURL: site, javaScriptEnabled: false });
  try {
    const response = await initial.goto("/v24/workbench", { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200);
    for (const label of ["Task title", "Editable criteria, one per line", "Bounty ID"]) {
      assert.equal(await initial.getByLabel(label, { exact: true }).isDisabled(), true, label + " accepted untracked input");
    }
    console.log("PASS Workbench waits for input handlers");
  } finally {
    await initial.close();
  }
  const byRole = (role, name) => page.getByRole(role, { name, exact: true });
  const link = name => byRole("link", name);
  const button = name => byRole("button", name);

  function checkRealm(network, prefix) {
    assert.equal(network.chainId, "onyx-1");
    assert.equal(network.realm, legacy + prefix);
  }
  async function visit(path) {
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200, "Cannot open " + path);
  }
  async function readWhile(path, action) {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "GET" && new URL(r.url()).pathname === path),
      action(),
    ]);
    const data = await response.json();
    assert.equal(response.status(), 200, path + " " + (data.error || response.status()));
    return data;
  }
  async function checkFunding(prefix) {
    const active = prefix === "/v25" && release === "v25";
    const api = "/api" + prefix + "/circuit";
    const state = await readWhile(api, () => visit(prefix + "/circuit?view=create"));
    checkRealm(state.network, prefix);
    assert.equal(state.ready, true);
    if (prefix === "/v25") {
      assert.equal(state.config.panelCommitSeconds, 300);
      if (active) {
        assert.equal(state.config.paused, false);
        assert.equal(state.fundingError, undefined);
        await button("Connect creator wallet").waitFor();
      } else {
        assert.match(state.fundingError, /V25 bounties are paused/i);
        await page.getByText(state.fundingError, { exact: true }).waitFor();
      }
      await page.getByLabel("Task title").fill("Onyx cutover draft");
      assert.equal(await button("Seal and fund").isDisabled(), true, "No wallet is connected");
      assert.equal(await link("V25 Proof Explorer").getAttribute("href"), "/v25/proof?search=");
    } else {
      assert.match(state.fundingError, /closed to new bounties/i);
      await link("Open V25 for new bounties").waitFor();
      assert.equal(await link("New bounty").getAttribute("href"), "/v25/circuit?view=create");
      assert.equal(await button("Seal and fund").count(), 0);
      assert.equal(await page.getByLabel("Task title").count(), 0);
    }
    // A balance check remains available for old votes, submissions and refunds.
    const funds = api + "?funds=1&viewer=" + deployer;
    const read = await page.request.get(funds);
    assert.equal(read.status(), 200, "Balance preflight unavailable for " + api);
    checkRealm(await read.json(), prefix);
    const deposit = await page.request.get(funds + "&funding=1");
    const result = await deposit.json();
    assert.equal(deposit.status(), active ? 200 : 409, api + " funding preflight " + (result.error || deposit.status()));
    if (active) checkRealm(result, prefix);
    else assert.equal(result.error, state.fundingError);
    console.log("PASS", api, "draft and funding controls,", active ? "ready" : "closed");
  }
  async function checkProof(prefix, id, navigate) {
    const { proof } = await readWhile("/api" + prefix + "/proof", navigate);
    checkRealm(proof.network, prefix);
    assert.equal(proof.task.id, id);
    assert.equal(proof.task.status, "SETTLED");
    const certificate = page.locator("article.proof-certificate");
    await certificate.getByText("Indexed proof", { exact: true }).waitFor();
    await certificate.getByText("Wallets, bounty ID and realm").click();
    await certificate.getByText(id, { exact: true }).first().waitFor();
    await certificate.getByText(legacy + prefix, { exact: true }).first().waitFor();
    console.log("PASS", prefix + "/proof/" + id, "settled proof");
  }
  for (const [prefix, id] of historical) {
    await checkFunding(prefix);
    await checkProof(prefix, id, () => visit(prefix + "/proof/" + id));
    await visit(prefix + "/workbench");
    const title = "Draft from " + (prefix || "V1") + " Workbench";
    const clauses = "Include the install command for the project.\nDocument the expected output of the install command.";
    await page.getByLabel("Task title").fill(title);
    await page.getByLabel("Editable criteria, one per line").fill(clauses);
    await button("Review in bounty form").click();
    await page.waitForURL(site + "/v25/circuit?view=create");
    await button("Load workbench draft").click();
    await page.getByText(/Draft loaded\. Review the criteria/).waitFor();
    assert.equal(await page.getByLabel("Task title").inputValue(), title);
    assert.equal(await page.getByLabel("Acceptance criteria", { exact: true }).inputValue(), clauses);
    console.log("PASS", prefix + "/workbench", "transferred draft to V25");
  }
  await checkFunding("/v25");
  for (const [prefix, id, seconds] of [["/v24", longPanel, 43200], ["/v25", fastPanel, 300]]) {
    const state = await readWhile("/api" + prefix + "/workflows", () => visit(prefix + "/workflows?id=" + id));
    checkRealm(state.network, prefix);
    assert.equal(state.task.id, id);
    assert.equal(state.panel.commitSeconds ?? 43200, seconds);
    await button("Refresh chain state").waitFor();
    assert.equal(await link("Open standard evidence and settlement controls").getAttribute("href"), prefix + "/circuit?id=" + id);
    if (prefix === "/v24") {
      assert.match(state.fundingError, /closed to new bounties/i);
      assert.equal(await link("Open Onyx V25 workflows").getAttribute("href"), "/v25/workflows");
    } else {
      assert.equal(Boolean(state.fundingError), release === "paused", state.fundingError);
    }
    console.log("PASS", prefix + "/workflows", "panel", seconds, "seconds");
  }
  await visit("/v25/developers");
  const lookup = link("Find and independently check exported proofs");
  assert.equal(await lookup.getAttribute("href"), "/v25/proof?search=");
  await readWhile("/api/v25/proof", () => lookup.click());
  await page.getByRole("searchbox").waitFor();
  await page.getByRole("link", { name: /View panel payout/i }).click();
  await page.waitForURL(site + "/v25/proof");
  await byRole("region", "Five-minute vote timeline").waitFor();
  await page.getByText("Archived proof · chain check available", { exact: true }).waitFor();
  const mainnet = byRole("region", "Mainnet deployment");
  await mainnet.getByText(legacy, { exact: true }).waitFor();
  const report = await readWhile("/api/mainnet/deployment", () => button("Verify mainnet").click());
  assert.equal(report.chain, "gnoland-1");
  assert.equal(report.realm, legacy);
  assert.equal(report.upload.height, 2331374);
  assert.equal(report.upload.verified, true);
  assert.equal(report.activation, "live");
  assert.equal(report.callable, true);
  assert.equal(report.enablement.verified, true);
  assert.equal(report.enablement.height, 2332292);
  assert.equal(report.enablement.storageDeposit, "10113500ugnot");
  assert.equal(await link("Activation transaction").getAttribute("href"), "https://rpc.gno.land/tx?hash=0x" + report.enablement.hash);
  await mainnet.getByText(/Upload and activation verified\. Realm live\./).waitFor();
  console.log("PASS", "Mainnet receipt", report.activation, "observed at", report.observedHeight);
  const explorer = page.locator(".proof-explorer").getByRole("link", { name: "Proof Explorer", exact: true });
  assert.equal(await explorer.getAttribute("href"), "/v25/proof?search=");
  await readWhile("/api/v25/proof", () => explorer.click());
  await page.getByRole("link", { name: /View panel payout/i }).waitFor();
  await page.getByRole("searchbox").fill(fastPanel);
  const results = await readWhile("/api/v25/proof", () => button("Search").click());
  assert.ok(results.tasks.some(task => task.id === fastPanel));
  assert.equal(new URL(page.url()).searchParams.get("search"), fastPanel);
  // The original QA task deliberately redirects to its permanent archive.
  // Cross-check the visible ID and realm against the real proof API too.
  await page.locator('a.task-card[href="/v25/proof/' + fastPanel + '"]').click();
  await page.waitForURL(site + "/v25/proof");
  await page.getByText("Archived proof · chain check available", { exact: true }).waitFor();
  const response = await page.request.get("/api/v25/proof?id=" + fastPanel);
  assert.equal(response.status(), 200);
  const { proof } = await response.json();
  checkRealm(proof.network, "/v25");
  assert.equal(proof.task.id, fastPanel);
  assert.equal(proof.task.status, "SETTLED");
  assert.equal(proof.panel.commitSeconds, 300);
  const badge = await page.request.get("/api/v25/proof-badge?id=" + fastPanel);
  assert.equal(badge.status(), 200, "The archived V25 payout needs a confirmed badge");
  assert.match(badge.headers()["content-type"], /^image\/png/);
  const png = await badge.body();
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [320, 68]);
  const archive = page.locator("article.proof-certificate");
  await archive.getByText("Wallets, bounty ID and realm").click();
  await archive.getByText(proof.task.id, { exact: true }).first().waitFor();
  await archive.getByText(proof.network.realm, { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS", site, release, "Onyx archive, live proof search and read-only cutover");
} finally {
  await browser.close();
}
