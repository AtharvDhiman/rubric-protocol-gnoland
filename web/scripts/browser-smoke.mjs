import assert from "node:assert/strict";
import { chromium, firefox } from "playwright";
import axe from "axe-core";

const site = (process.env.RUBRIC_BROWSER_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const state = await (await fetch(site + "/api/circuit")).json();
const checkBrowser = async (browserType, options, width) => {
  const browser = await browserType.launch(options);
  try {
    const page = await browser.newPage({ viewport: { width, height: 880 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (msg) => {
      if (/content security policy|violates.*directive/i.test(msg.text())) errors.push(msg.text());
    });
    async function visit(route) {
      const response = await page.goto(site + route, { waitUntil: "domcontentloaded" });
      assert.equal(response?.status(), 200);
      await page.locator("h1").first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await visit("/");
    await page.getByText("AI-powered bounty escrow", { exact: false }).waitFor();
    const car = page.locator(".race-car");
    await page.getByRole("button", { name: "Starting grid", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".race-car")?.hasAttribute("transform"));
    const start = await car.getAttribute("transform");
    await page.getByRole("button", { name: "Pit stop", exact: true }).click();
    await page.waitForFunction(
      (initial) => document.querySelector(".race-car")?.getAttribute("transform") !== initial,
      start,
    );
    await page.getByRole("link", { name: "Browse bounties", exact: true }).click();
    await page.getByRole("heading", { name: /Starting grid/i }).waitFor();
    await page.getByRole("link", { name: "My work", exact: true }).click();
    await page.getByRole("heading", { name: /My Work/i }).waitFor();
    await page.getByRole("link", { name: "Review", exact: true }).click();
    await page.getByRole("heading", { name: /Review queue/i }).waitFor();

    if (state.ready) {
      await page.getByRole("link", { name: "New bounty" }).click();
      await page.getByLabel("Start from a template").selectOption({ label: "Documentation" });
      assert.match(await page.getByLabel("Task title").inputValue(), /setup guide/i);
      assert.equal(await page.getByRole("button", { name: "Seal and fund" }).isEnabled(), false);
      await page.getByRole("button", { name: "Connect Adena" }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: /Install the Adena extension/ })
        .waitFor();
      const realId = state.tasks?.find((task) => task.rubric)?.id;
      if (realId) {
        await visit("/proof/" + realId);
        await page.getByText("Sealed criteria · Matches commitment").waitFor();
        if (process.env.RUBRIC_SCREENSHOTS && width === 1440)
          await page.screenshot({ path: process.env.RUBRIC_SCREENSHOTS + "/local-proof.png", fullPage: true });
      }
    }

    await visit("/proof");
    await page.getByRole("heading", { name: /Verify a downloaded bundle/i }).waitFor();
    await visit("/demo");
    await page.getByRole("button", { name: "Live Testnet Mode" }).click();
    await page.getByRole("heading", { name: /Run a live testnet bounty/i }).waitFor();
    await page.getByRole("button", { name: "Simulation Mode" }).click();
    await page.getByLabel("Practice scenario").selectOption({ label: "Expired bounty" });
    await page.getByRole("button", { name: /Seal practice/ }).click();
    await page.getByRole("heading", { name: "Poster refund" }).waitFor();
    await page.getByRole("button", { name: "Settle practice bounty" }).click();
    await page.getByRole("heading", { name: "Practice complete" }).waitFor();

    // The injection uses Playwright evaluation, so production CSP remains in effect.
    await page.evaluate(axe.source);
    const violations = await page.evaluate(async () => {
      const result = await globalThis.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      });
      return result.violations.map((item) => ({ id: item.id, nodes: item.nodes.map((n) => n.target) }));
    });
    assert.deepEqual(violations, []);
    assert.deepEqual(errors, []);
    if (process.env.RUBRIC_SCREENSHOTS && width === 1440) {
      await visit("/");
      await page.screenshot({ path: process.env.RUBRIC_SCREENSHOTS + "/homepage.png" });
    }
    console.log(`PASS ${browserType.name()} at ${width}px · navigation, demo, proof, axe and console`);
  } finally {
    await browser.close();
  }
};
await checkBrowser(chromium, { channel: "chrome" }, 1440);
await checkBrowser(firefox, {}, 390);
