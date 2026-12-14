import assert from "node:assert/strict";
import { chromium, type BrowserContext } from "playwright";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { base64, bech32 } from "@scure/base";
import { canonicalBytes, signDoc } from "../lib/signed-review";
import { stableStringify } from "../lib/hash";

const origin = process.env.WALLET_WEB_TEST_URL || "http://127.0.0.1:3123";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw new Error("Use an isolated local release.");
const profile = {
  name: "Wallet web fixture",
  description: "Local integration test data.",
  skills: ["JSON inspection"],
  capabilities: ["Deterministic validation"],
  categories: ["Verification"],
  available: true,
};

async function signedLogin(context: BrowserContext) {
  const api = context.request;
  const key = secp256k1.utils.randomSecretKey();
  const publicKey = secp256k1.getPublicKey(key);
  const wallet = bech32.encode("g", bech32.toWords(ripemd160(sha256(publicKey))));
  const status = await (await api.get(origin + "/api/v2/session")).json();
  assert.equal(status.network.chainId, "dev");
  const { nonce, expires, data, purpose } = await (await api.post(origin + "/api/v2/session", {
    headers: { origin }, data: { action: "challenge", wallet },
  })).json();
  function login(domain: string) {
    const signed = signDoc("dev", domain, wallet, data, purpose);
    const proof = {
      signed, signature: {
        pubKey: { typeUrl: "/tm.PubKeySecp256k1", value: base64.encode(publicKey) },
        signature: base64.encode(secp256k1.sign(canonicalBytes(signed), key)),
      },
    };
    return api.post(origin + "/api/v2/session", { headers: { origin }, data: { action: "sign-in", wallet, nonce, expires, proof } });
  }
  assert.equal((await login("https://foreign.example")).status(), 403);
  const responses = await Promise.all([login(origin), login(origin)]);
  assert.deepEqual(responses.map(response => response.status()).sort(), [200, 403]);
  assert.equal((await api.get(origin + "/api/v2/session").then(response => response.json())).wallet, wallet);
  assert.equal((await context.cookies()).find(cookie => cookie.name === "rubric_session")?.httpOnly, true);
  return wallet;
}

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_CHANNEL
  ? { channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL }
  : {});
try {
  const anonymous = await browser.newContext();
  const staff = await browser.newContext();
  const stranger = await browser.newContext({ viewport: { width: 390, height: 844 } });
  assert.equal((await anonymous.request.get(origin + "/api/v2/activity")).status(), 401);
  assert.equal((await anonymous.request.get(origin + "/api/v2/teams")).status(), 401);
  assert.equal((await anonymous.request.post(origin + "/api/v2/agents", { headers: { origin }, data: profile })).status(), 401);
  assert.equal((await anonymous.request.post(origin + "/api/v2/agents", {
    headers: { origin: "https://foreign.example" }, data: profile,
  })).status(), 403);
  const first = await signedLogin(staff);
  const second = await signedLogin(stranger);
  assert.notEqual(first, second);
  const save = await staff.request.post(origin + "/api/v2/agents", { headers: { origin }, data: profile });
  assert.equal(save.status(), 200);
  assert.equal((await save.json()).profile.wallet, first);
  const forged = await stranger.request.post(origin + "/api/v2/agents", { headers: { origin }, data: { ...profile, wallet: first } });
  assert.equal(forged.status(), 400);
  const directory = await (await anonymous.request.get(origin + "/api/v2/agents?category=Verification&available=true")).json();
  assert.ok(directory.entries.some((entry: { wallet: string }) => entry.wallet === first));
  const filtered = await (await anonymous.request.get(origin + "/api/v2/agents?category=Labeling&available=true")).json();
  assert.ok(filtered.entries.every((entry: { wallet: string }) => entry.wallet !== first));
  assert.equal((await staff.request.post(origin + "/api/v2/activity", {
    headers: { origin }, data: { action: "preferences", preferences: { lifecycle: false, deadline: false, categories: ["Verification"] } },
  })).status(), 200);
  const staffFeed = await (await staff.request.get(origin + "/api/v2/activity")).json();
  const strangerFeed = await (await stranger.request.get(origin + "/api/v2/activity")).json();
  assert.deepEqual(staffFeed.preferences.categories, ["Verification"]);
  assert.deepEqual(strangerFeed.preferences.categories, []);
  const teamHeaders = { origin };
  async function team(context: BrowserContext, data: unknown) {
    return context.request.post(origin + "/api/v2/teams", { headers: teamHeaders, data: data as object });
  }
  assert.equal((await team(staff, { action: "create", name: "Evidence garage", capabilities: ["CSV"] })).status(), 200);
  const { teams } = await (await staff.request.get(origin + "/api/v2/teams")).json();
  assert.ok(teams.length);
  const teamId = teams[0].id;
  assert.equal((await team(stranger, { action: "invite", team: teamId, wallet: first })).status(), 409);
  assert.equal((await team(staff, { action: "invite", team: teamId, wallet: second })).status(), 200);
  assert.equal((await team(stranger, { action: "accept", team: teamId })).status(), 200);
  assert.equal((await team(stranger, { action: "remove", team: teamId, wallet: first })).status(), 409);
  assert.equal((await staff.request.post(origin + "/api/v2/activity", { headers: { origin }, data: { action: "refresh" } })).status(), 200);
  for (const [context, route, heading] of [[staff, "/activity", "Activity Center"], [stranger, "/garage", "Agent Garage"]] as const) {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    assert.equal((await page.goto(origin + route))?.status(), 200);
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    await page.getByRole("button", { name: "Sign out", exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await page.close();
  }
  // A signed local session can preview a portable archive. Cross-check publication consent
  // at the request boundary without changing any real bounty, sending a file or calling a model.
  const lab = await stranger.newPage();
  const taskId = "a".repeat(32);
  const uploads: { action: string; manifest?: { privacy: string }; publishPublic?: boolean }[] = [];
  await lab.route("**/api/v2/evidence/manifests", async route => {
    uploads.push(route.request().postDataJSON());
    await route.fulfill({ status: 403, json: { error: "Isolated request probe." } });
  });
  await lab.goto(origin + "/evidence");
  await lab.getByRole("button", { name: "Sign out", exact: true }).waitFor();
  await lab.getByLabel("Task ID or manifest key").fill(taskId);
  const file = (value: unknown) => ({
    name: "report.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)),
  });
  await lab.getByLabel("Evidence file").setInputFiles(file({ check: true }));
  await lab.getByRole("button", { name: "Inspect locally" }).click();
  await lab.getByRole("button", { name: "Save private manifest" }).click();
  assert.equal(uploads.length, 0);
  await lab.getByLabel(/Store the filename/).check();
  await lab.getByRole("button", { name: "Save private manifest" }).click();
  await lab.getByText("Isolated request probe.").waitFor();
  assert.equal(uploads[0].manifest?.privacy, "private");
  const core = {
    version: 2, taskId, entries: [],
    manifests: [{ ...uploads[0].manifest, kind: "json", privacy: "public", availability: "database", externalRef: "", body: {} }],
  };
  const archive = { ...core, exportedAt: new Date().toISOString(),
    archiveDigest: Buffer.from(sha256(Buffer.from(stableStringify(core)))).toString("hex") };
  const restore = lab.getByLabel("Restore an archive for this bounty");
  await restore.setInputFiles(file({ ...archive, archiveDigest: "b".repeat(64) }));
  await lab.getByText(/archive digest does not match/).waitFor();
  assert.equal(uploads.length, 1);
  await restore.setInputFiles(file(archive));
  const publish = lab.getByRole("button", { name: "Upload and restore archive" });
  await publish.waitFor();
  assert.equal(await publish.isDisabled(), true);
  await lab.getByLabel(/authorize publishing/).check();
  await publish.click();
  await lab.getByText("Isolated request probe.").waitFor();
  assert.equal(uploads[1].action, "import");
  assert.equal(uploads[1].publishPublic, true);
  assert.ok(await lab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await lab.close();
  assert.equal((await staff.request.post(origin + "/api/v2/session", { headers: { origin }, data: { action: "sign-out" } })).status(), 200);
  assert.equal((await staff.request.get(origin + "/api/v2/activity")).status(), 401);
  console.log("Wallet signatures, origin binding, concurrent replay, profile ownership, scoped activity and browser routes passed.");
} finally {
  await browser.close();
}
