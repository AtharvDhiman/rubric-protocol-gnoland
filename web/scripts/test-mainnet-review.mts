// Run with npx tsx scripts/test-mainnet-review.mts against a local Next server.
// The browser is isolated. It never contacts an RPC, signs, or publishes data.
import assert from "node:assert/strict";
import { bech32 } from "@scure/base";
import { chromium, firefox } from "playwright";
import { hashRubricHex, hashSubmissionHex } from "../lib/hash";
import { reviewHoldHash } from "../lib/review";
import { mainnetNetwork } from "../lib/realm-paths";
import { creator } from "../lib/mainnet-deployment.mjs";

const site = new URL(process.env.RUBRIC_BROWSER_URL || "http://127.0.0.1:3100");
assert.ok(["127.0.0.1", "localhost"].includes(site.hostname), "Review fixtures must stay local.");
const wallet = (n: number) => bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(n)));
const reviewer = wallet(1);
const now = Math.floor(Date.now() / 1000);
const rubric = { title: "Local review fixture", clauses: ["Give a lap time."] };
const submission = "The lap took 92 seconds.", hold = "Compare the timing record.";
const task = {
  id: "a".repeat(32), rubric, submission, hold, poster: wallet(2), worker: wallet(3),
  rubricHash: hashRubricHex(rubric), submissionHash: hashSubmissionHex(submission), holdHash: reviewHoldHash(hold),
  status: "HELD", amount: 100000, deadline: now - 604, signer: "", method: "", verdictHash: "",
  confidence: 0, decidedAt: 0, challenge: false, panelSize: 0,
};
const config = {
  admin: creator, verifier: wallet(4), feeRecipient: creator, feeBps: 200, maxBounty: 100000,
  paused: true, grace: 604800, challengeWindow: 86400, panelCommitSeconds: 43200,
};
const funds = { fee: 22000, balance: 600000 };
for (const mobile of [false, true]) {
  const browser = await (mobile ? firefox.launch() : chromium.launch({ channel: "chrome" }));
  try {
    const page = await browser.newPage({
      viewport: { width: mobile ? 390 : 1366, height: 820 }, reducedMotion: "reduce", serviceWorkers: "block",
    });
    const failures: string[] = [];
    let checks = 0;
    page.on("pageerror", error => failures.push(error.message));
    await page.addInitScript({ content: `(() => {
      const account = { status: "SUCCESS", data: { chainId: "gnoland-1", address: ${JSON.stringify(reviewer)} } };
      window.adena = {
        AddEstablish: async () => account, GetAccount: async () => account,
        DoContract: () => { throw new Error("Unexpected transaction request in local test"); },
      };
    })()` });
    await page.route("**/*", route => {
      const request = route.request();
      const { origin, pathname, searchParams: params } = new URL(request.url());
      if (origin !== site.origin || (request.method() !== "GET" && !pathname.startsWith("/__next"))) {
        failures.push(request.method() + " " + pathname);
        return route.abort();
      }
      if (pathname !== "/api/mainnet/circuit") return route.continue();
      const authorized = params.get("viewer") === reviewer;
      if (params.has("funds")) {
        assert.equal(authorized, true);
        assert.equal(params.get("id"), task.id);
        assert.equal(params.get("method"), "RecordVerdict");
        assert.equal(params.get("submission"), task.submissionHash);
        if (++checks === 3) return route.fulfill({ status: 403, json: { error: "Reviewer permission revoked" } });
        return route.fulfill({ json: {
          ...funds, ...mainnetNetwork, viewer: reviewer, funding: false, review: { id: task.id, submission: task.submissionHash },
        } });
      }
      return route.fulfill({ json: {
        ready: true, network: mainnetNetwork, config, serverTime: now, reviewer: authorized, task,
        receipts: [{ task: task.id, hash: "e".repeat(64), method: "RecordHold", commitment: task.holdHash,
          signer: config.verifier, time: now * 1000, height: 1 }],
        mainnetAttemptsLeft: 0, funds, tasks: [], notes: [], stats: null, activity: {}, total: 0, more: false,
      } });
    });
    await page.goto(site.origin + "/mainnet/circuit?id=" + task.id, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByText(/Connect an independent mainnet reviewer/).waitFor();
    const preview = page.getByRole("button", { name: "Preview mainnet decision" });
    assert.equal(await preview.count(), 0);
    await page.getByRole("button", { name: "Connect Adena" }).click();
    await preview.waitFor({ timeout: 8000 }).catch(async error => {
      console.error(failures, await page.locator("main").innerText());
      throw error;
    });
    assert.equal(await page.getByRole("button", { name: "Sign review note" }).count(), 0);
    await page.locator('[name="reason0"]').fill("Checked the original timing record");
    await page.locator('[name="summary"]').fill("The recorded lap was reviewed");
    for (const pass of [true, false]) {
      await page.locator('[name="pass0"]').selectOption(pass ? "yes" : "no");
      await preview.click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText(pass ? "Approve and pay" : "Reject and refund", { exact: true }).waitFor();
      assert.ok((await dialog.innerText()).includes(pass ? task.worker : task.poster));
      assert.ok((await dialog.innerText()).includes(pass ? "0.098 GNOT" : "0.1 GNOT"));
      const proceed = dialog.getByRole("button", { name: "Continue to Adena" });
      assert.equal(await proceed.isDisabled(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      if (pass) await dialog.getByRole("button", { name: "Cancel" }).click();
      else {
        await dialog.getByRole("checkbox").check();
        await proceed.click();
        await page.getByText("Reviewer permission revoked", { exact: true }).waitFor();
      }
    }
    assert.equal(checks, 3);
    assert.deepEqual(failures, []);
    console.log(mobile ? "Firefox mobile" : "Chrome desktop", "review dialog and final authorization check passed");
  } finally {
    await browser.close();
  }
}
