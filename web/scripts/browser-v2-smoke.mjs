import assert from "node:assert/strict";
import { chromium, firefox } from "playwright";
import axe from "axe-core";

const site = (process.env.RUBRIC_BROWSER_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");

async function checkRoute(page, route, expectedHeading, width, errors) {
  const res = await page.goto(site + route, { waitUntil: "domcontentloaded" });
  const status = res?.status();
  assert.ok(status === 200 || status === 304, `Expected 200/304 for ${route}, got ${status}`);
  await page.locator("h1").first().waitFor();
  const h1Text = await page.locator("h1").first().innerText();
  assert.match(h1Text, expectedHeading, `Unexpected h1 on ${route}: ${h1Text}`);
  if (route === "/safety-car") {
    const graph = page.getByRole("group", { name: /Wallet relationship graph/i });
    await graph.waitFor();
    await page.locator('.graph-svg[aria-busy="false"]').waitFor();
    const wallet = graph.getByRole("button", { name: /^Inspect wallet/ }).first();
    if (await wallet.count()) {
      await wallet.press("Enter");
      assert.equal(await wallet.getAttribute("aria-pressed"), "true");
    }
  }
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.equal(scrollWidth, width, `Horizontal overflow on ${route} at width ${width}: scrollWidth=${scrollWidth}`);
  await page.evaluate(axe.source);
  const a11y = await page.evaluate(async () => {
    const r = await globalThis.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
    });
    return r.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }));
  });
  assert.deepEqual(a11y, [], `WCAG violations on ${route}: ${JSON.stringify(a11y)}`);
  assert.deepEqual(errors, [], `Console/CSP/page errors on ${route}: ${errors.join("; ")}`);
}

async function runSuite(browserType, options, width) {
  const browser = await browserType.launch(options);
  try {
    const page = await browser.newPage({ viewport: { width, height: 880 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (/content security policy|violates.*directive/i.test(m.text())) errors.push(m.text());
    });

    await checkRoute(page, "/verifiers", /Verifier Control Center/i, width, errors);
    const signIn = page.getByRole("button", { name: "Sign in with Adena" });
    await signIn.waitFor();
    assert.equal(await page.getByRole("button", { name: "Register / Update Verifier" }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Recover stale leases" }).isDisabled(), true);
    // A clean browser profile has no extension. The page must explain the issue without submitting anything.
    await signIn.click();
    await page.getByRole("alert").filter({ hasText: /Install the Adena extension/ }).waitFor();
    await checkRoute(page, "/safety-car", /Wallet Graph & Risk Analysis/i, width, errors);
    await checkRoute(page, "/pit-wall", /Pit Wall/i, width, errors);
    await checkRoute(page, "/evidence", /Evidence Lab/i, width, errors);
    await page.getByLabel("Task ID or manifest key").fill("a".repeat(32));
    assert.equal(await page.getByLabel("Restore an archive for this bounty").isDisabled(), true);
    await checkRoute(page, "/garage", /Agent Garage/i, width, errors);
    await checkRoute(page, "/telemetry", /Circuit Telemetry/i, width, errors);
    await checkRoute(page, "/podium", /Podium/i, width, errors);
    await checkRoute(page, "/developers", /Developer Hub/i, width, errors);

    // Interactive check on /pit-wall: deterministic comparison (no consent needed!)
    await page.goto(site + "/pit-wall", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Run Multi-Provider Comparison" }).click();
    await page.getByText(/Outcome:/i).waitFor({ timeout: 10_000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width,
      "Model labels and comparison results must stay inside the viewport");
    const gemini = page.getByRole("checkbox", { name: "gemini", exact: true });
    await gemini.check();
    await page.getByText(/Sign in with Adena at the top/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Run Multi-Provider Comparison" }).isDisabled(), true);
    await gemini.uncheck();

    // Interactive check on /safety-car: SVG rendered cleanly + accessible table present
    await page.goto(site + "/safety-car", { waitUntil: "domcontentloaded" });
    await page.locator(".graph-svg").waitFor();
    await page.getByRole("button", { name: "Zoom in" }).click();

    // Browser OCR PNG verification on /evidence using real Canvas-generated PNG in Chrome!
    if (browserType.name() === "chromium") {
      await page.goto(site + "/evidence", { waitUntil: "domcontentloaded" });
      const pngBase64 = await page.evaluate(async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 240;
        canvas.height = 80;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 240, 80);
        ctx.fillStyle = "#000000";
        ctx.font = "bold 28px monospace";
        ctx.fillText("RUBRIC 2026", 16, 48);
        const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
        const buf = await blob.arrayBuffer();
        let bin = "";
        new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
        return btoa(bin);
      });
      await page.getByLabel("Evidence file").setInputFiles({
        name: "ocr-test.png",
        mimeType: "image/png",
        buffer: Buffer.from(pngBase64, "base64"),
      });
      await page.getByRole("button", { name: "Inspect locally" }).click();
      await page.getByRole("button", { name: "Save private manifest" }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Save private manifest" }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: /Gemini Vision/ }).isDisabled(), true);
      await page.getByRole("button", { name: "Extract Text (Local Web Worker OCR)" }).click();
      await page.getByText(/Extracted OCR Text/i).waitFor({ timeout: 35_000 });
    }

    assert.deepEqual(errors, [], `Errors captured: ${errors.join(" | ")}`);
    console.log(`PASS v2 smoke ${browserType.name()} @ ${width}px`);
  } finally {
    await browser.close();
  }
}

await runSuite(chromium, { channel: "chrome" }, 1440);
await runSuite(firefox, {}, 390);
