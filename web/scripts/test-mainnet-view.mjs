import assert from "node:assert/strict";
import axe from "axe-core";
import { chromium, firefox } from "playwright";
import { chain, realm, height, uploadHash, enablement } from "../lib/mainnet-deployment.mjs";

// Point RUBRIC_BROWSER_URL at a running production build. The initial read and
// retry use the real endpoint. Only the transient outage is intercepted.
const site = (process.env.RUBRIC_BROWSER_URL || "http://127.0.0.1:3100").replace(/\/$/, "");
const api = site + "/api/mainnet/overview";
const format = n => n.toLocaleString("en-US");
const amount = n => (n / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 }) + " GNOT";

async function checkBrowser(driver, options, width) {
  const browser = await driver.launch(options);
  try {
    const page = await browser.newPage({
      viewport: { width, height: 880 }, reducedMotion: "reduce", serviceWorkers: "block",
    });
    const errors = [];
    let outage = false;
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (/content security policy|violates.*directive/i.test(message.text())) errors.push(message.text());
    });
    await page.route("**/*", route => {
      const request = route.request();
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
        errors.push("Blocked unexpected " + request.method() + " " + new URL(request.url()).pathname);
        return route.abort();
      }
      if (outage && request.url() === api)
        return route.fulfill({ status: 503, json: { error: "Mainnet temporarily unavailable." } });
      return route.continue();
    });

    const main = page.getByRole("main");
    const refresh = main.getByRole("button", { name: /^Refresh$/i });
    const empty = main.getByText("No mainnet bounties yet", { exact: true });
    const alert = main.getByRole("alert");
    const balances = main.locator('dl[aria-label="Mainnet balances"]');
    const latest = main.getByRole("list", { name: "Latest mainnet bounties" });
    async function read(action, status = 200) {
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url() === api && r.request().method() === "GET", { timeout: 42000 }),
        action(),
      ]);
      assert.equal(response.status(), status);
      return response.json();
    }
    async function checkLayout() {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        "Horizontal overflow at " + page.viewportSize().width + "px");
      const violations = await page.evaluate(async () => {
        const result = await globalThis.axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
        });
        return result.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) }));
      });
      assert.deepEqual(violations, []);
    }
    async function checkReport(report) {
      assert.equal(report.chain, chain);
      assert.equal(report.realm, realm);
      assert.equal(report.activation, "live");
      assert.equal(report.callable, true);
      assert.equal(report.paused, report.config.paused);
      assert.ok(Number.isSafeInteger(report.observedHeight) && report.observedHeight >= enablement.height);
      await main.getByText("Realm live", { exact: true }).waitFor();
      await main.getByText(report.paused ? "New deposits paused" : "Contract accepting deposits", { exact: true }).waitFor();
      const observed = main.locator('a[href="https://rpc.gno.land/block?height=' + report.observedHeight + '"]');
      await observed.waitFor();
      assert.ok((await observed.textContent()).includes("Block " + format(report.observedHeight)));
      assert.equal(await alert.count(), 0);
      const { locked, paid, returned, fees } = report.stats;
      assert.deepEqual(await balances.locator("dd").allTextContents(), [locked, paid, returned, fees].map(amount));
      for (const [label, tx, hash, block] of [
        ["Upload", report.upload, uploadHash, height],
        ["Activation", report.enablement, enablement.hash, enablement.height],
      ]) {
        assert.equal(tx.verified, true);
        assert.equal(tx.hash, hash);
        assert.equal(tx.height, block);
        const receipt = main.locator('#receipts a[href="https://rpc.gno.land/tx?hash=0x' + hash + '"]');
        await receipt.waitFor();
        const text = await receipt.textContent();
        assert.ok(text.includes(label + " verified"));
        assert.ok(text.includes("Block " + format(block)));
      }
      if (report.tasks.length) {
        assert.equal(await empty.count(), 0);
        assert.equal(await latest.getByRole("listitem").count(), report.tasks.length);
        for (const task of report.tasks)
          await latest.locator('a[href="/mainnet/circuit?id=' + task.id + '"]').waitFor();
      } else {
        await empty.waitFor();
        assert.equal(await latest.count(), 0);
      }
    }

    const initial = await read(async () => {
      const response = await page.goto(site + "/mainnet", { waitUntil: "domcontentloaded" });
      assert.equal(response?.status(), 200);
    });
    await main.getByText("Real GNOT · " + chain, { exact: true }).waitFor();
    assert.equal(await main.getByRole("link", { name: "Open mainnet circuit" }).getAttribute("href"), "/mainnet/circuit");
    const realmLink = main.getByRole("link", { name: "Open realm" });
    await realmLink.waitFor();
    assert.equal(await realmLink.getAttribute("href"), "https://" + realm);
    const auto = main.getByRole("checkbox", { name: /Auto/ });
    assert.equal(await auto.isChecked(), true);
    await auto.uncheck();
    await checkReport(initial);
    await main.getByText("Operator addresses", { exact: true }).click();
    await main.locator("details code").filter({ hasText: initial.config.verifier }).first().waitFor();
    await page.evaluate(axe.source);
    await checkLayout();

    outage = true;
    await read(() => refresh.click(), 503);
    await alert.filter({ hasText: /Could not verify mainnet data/ }).waitFor();
    await main.getByText("Data unavailable", { exact: true }).waitFor();
    for (const stale of [empty, balances, latest, main.locator("#receipts"), main.getByText("Realm live")])
      assert.equal(await stale.count(), 0, "A failed read must clear all stale activity and receipt badges");
    await checkLayout();

    outage = false;
    const recovered = await read(() => refresh.click());
    await checkReport(recovered);
    assert.equal(await auto.isChecked(), false);

    // Navigate the same isolated mainnet circuit a visitor sees. No extension,
    // signing, evidence publication or transaction is needed for these checks.
    async function openRead(path, link) {
      const [response] = await Promise.all([
        page.waitForResponse(r => {
          const url = new URL(r.url());
          return url.origin === new URL(site).origin && url.pathname + url.search === "/api/mainnet/" + path &&
            r.request().method() === "GET";
        }),
        main.getByRole("link", { name: link, exact: true }).click(),
      ]);
      assert.equal(response.status(), 200, "Mainnet " + path + " read failed");
      return response.json();
    }
    const grid = await openRead("circuit", "Open mainnet circuit");
    assert.equal(grid.network.chainId, chain);
    assert.equal(grid.network.realm, realm);
    assert.equal(grid.ready, true);
    await main.getByText("Mainnet · " + chain, { exact: true }).waitFor();
    await main.getByRole("button", { name: "Apply filters" }).waitFor();
    const draft = await openRead("circuit?view=create", "New bounty");
    assert.equal(draft.network.chainId, chain);
    assert.equal(draft.network.realm, realm);
    assert.ok(Number.isSafeInteger(draft.mainnetAttemptsLeft));
    await main.getByText("Standard mainnet escrow", { exact: true }).waitFor();
    assert.equal(await main.locator('[name="challenge"], a[href="/mainnet/workbench"]').count(), 0);
    if (draft.fundingError) await main.getByText(draft.fundingError, { exact: true }).waitFor();
    await main.locator('input[name="amount"]').fill("0.000001");
    await main.getByText(/Allow up to 1 GNOT for storage/).waitFor();
    assert.equal(await main.getByRole("button", { name: "Review mainnet deposit" }).isDisabled(), true);
    assert.equal(await main.getByRole("dialog").count(), 0);
    const proofs = await openRead("proof?q=&cursor=", "Proof Explorer");
    assert.ok(Array.isArray(proofs.tasks));
    await main.locator('form[action="/mainnet/proof"]').waitFor();
    await main.getByRole("link", { name: "Browse bounties" }).waitFor();
    assert.equal(await main.locator('a[href^="/v25/"], a[href^="/v24/"]').count(), 0);
    assert.deepEqual(errors, []);
    console.log("PASS", driver.name(), width + "px", chain, "block", recovered.observedHeight,
      "receipts, balances, refresh, outage recovery, layout, axe, circuit, draft and proof isolation");
  } finally {
    await browser.close();
  }
}

await checkBrowser(chromium, { channel: "chrome" }, 1440);
await checkBrowser(firefox, {}, 390);
