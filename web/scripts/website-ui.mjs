// Read-only walkthrough for the Onyx website. This never connects a wallet.
import assert from "node:assert/strict";
import { chromium, firefox } from "playwright";
import axe from "axe-core";

const base = (process.env.RUBRIC_BROWSER_URL ?? "http://127.0.0.1:3278").replace(/\/$/, "");
const out = process.env.RUBRIC_SCREENSHOTS;
const sizes = process.env.RUBRIC_WIDTHS?.split(",").map(Number) ?? [1440, 390];

async function observeEngine(page) {
  // Tap the final mix in parallel. The browser still fetches, decodes and plays
  // the recording through the real destination, including all gain ramps.
  await page.addInitScript(() => {
    const meters = [];
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (destination, ...args) {
      const result = connect.call(this, destination, ...args);
      if (destination === this.context.destination) {
        const meter = this.context.createAnalyser();
        meter.fftSize = 512;
        connect.call(this, meter, args[0] ?? 0);
        meters.push(meter);
      }
      return result;
    };
    const samples = new Float32Array(512);
    window.engineHasSignal = () => meters.some(meter => {
      if (meter.context.state !== "running") return false;
      meter.getFloatTimeDomainData(samples);
      return samples.some(sample => Math.abs(sample) > 0.0001);
    });
    // Catch even a brief accidental playback during countdown or a jump start.
    const start = AudioBufferSourceNode.prototype.start;
    window.engineStarts = 0;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = start.apply(this, args);
      if (this.buffer?.duration > 0.1) window.engineStarts++;
      return result;
    };
  });
  let recordingFetched = false;
  page.on("response", response => {
    if (response.url() === base + "/audio/formula-engine.mp3" && response.ok()) recordingFetched = true;
  });
  return {
    async untouched() {
      assert.equal(await page.evaluate(() => window.engineStarts), 0, "unexpected engine playback");
    },
    async audible() {
      await page.waitForFunction(() => window.engineHasSignal(), null, { timeout: 5000 });
      assert.ok(recordingFetched, "expected the local Formula engine recording");
    },
    async quiet() {
      await page.waitForFunction(() => !window.engineHasSignal(), null, { timeout: 350 });
    },
  };
}

async function expectNoDrive(page) {
  // Observe the whole score-to-track handoff window, including a delayed start.
  await assert.rejects(page.getByRole("button", { name: "Pause drive", exact: true })
    .waitFor({ timeout: 2200 }), { name: "TimeoutError" });
  assert.ok(await page.getByRole("button", { name: "Auto drive", exact: true }).isVisible());
}

async function checkDrive(browser, viewport, issues) {
  const touch = viewport.width < 761;
  const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: "no-preference" });
  page.on("pageerror", error => issues.push(error.message));
  const engine = await observeEngine(page);
  const sound = section => page.locator(section).getByRole("button", { name: "Engine sound", exact: true });
  const checkSound = async enabled => {
    for (const section of ["#lights-out", "#format"]) {
      assert.equal(await sound(section).getAttribute("aria-pressed"), String(enabled), section + " engine control");
    }
  };
  const button = name => page.getByRole("button", { name, exact: true });
  const activate = control => touch ? control.tap() : control.click();
  const press = name => activate(button(name));
  const phase = state => page.locator('#lights-out [data-phase="' + state + '"]').waitFor({ timeout: 10000 });
  const moving = async () => {
    await button("Pause drive").waitFor({ timeout: 5000 });
    // Measure the car along the SVG road. Scrolling a stationary illustration is insufficient.
    const start = await page.locator("#format .race-car").evaluate(car => car.getCTM().f);
    await page.waitForFunction(y => {
      const car = document.querySelector("#format .race-car");
      const rect = car.getBoundingClientRect();
      return car.getCTM().f > y + 30 && rect.top > 0 && rect.bottom < innerHeight;
    }, start, { timeout: 5000 });
  };

  // The manual button must work in a fresh session without a launch or previous score.
  await page.goto(base + "/#format");
  await page.locator("#format .race-car[transform]").waitFor();
  await checkSound(true);
  await engine.untouched();
  await press("Auto drive");
  await moving();
  await engine.audible();
  await activate(sound("#format"));
  await checkSound(false);
  await engine.quiet();
  await moving();
  await activate(sound("#format"));
  await checkSound(true);
  await engine.audible();
  await press("Pause drive");
  await button("Auto drive").waitFor();
  await engine.quiet();
  await press("Auto drive");
  await moving();
  await engine.audible();
  await page.mouse.wheel(0, 80);
  await button("Auto drive").waitFor({ timeout: 3000 });
  await engine.quiet();

  // Recreate the audio graph so the launch cannot rely on a previous drive.
  await page.reload();
  await page.locator("#lights-out").evaluate(el => el.scrollIntoView({ behavior: "instant" }));
  await activate(sound("#lights-out"));
  await checkSound(false);
  await activate(sound("#lights-out"));
  await checkSound(true);
  await press("Start practice");
  await press("Launch");
  await phase("early");
  await expectNoDrive(page);
  await press("Try again");
  await phase("go");
  await engine.untouched();
  if (touch) await press("Launch");
  else await page.keyboard.press("Space");
  await phase("finished");
  await engine.audible();
  // No scrolling or button press between the successful launch and visible movement.
  await moving();
  await engine.audible();
  await press("Pause drive");
  await button("Auto drive").waitFor();
  await engine.quiet();
  await page.close();
}

for (const width of sizes) {
  const mobile = width < 761;
  const browser = await (width === 390 ? firefox.launch() : chromium.launch({ channel: "chrome" }));
  try {
    const page = await browser.newPage({ viewport: { width, height: mobile ? 844 : 900 }, reducedMotion: "reduce" });
    const engine = await observeEngine(page);
    const issues = [];
    page.on("pageerror", error => issues.push(error.message));
    page.setDefaultTimeout(30000);
    const button = name => page.getByRole("button", { name, exact: true });
    const snapshot = async (name, fullPage = false) => {
      await page.evaluate(() => document.fonts.ready);
      if (out) await page.screenshot({ path: out + "/" + name + width + ".png", fullPage, animations: "disabled" });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, name + " overflow");
    };
    const audit = async (name) => {
      await page.evaluate(axe.source);
      const violations = await page.evaluate(async () => (await globalThis.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
      })).violations.map(v => [v.id, v.nodes.map(n => n.target)]));
      assert.deepEqual(violations, [], name + " accessibility " + JSON.stringify(violations));
    };
    await page.goto(base + "/", { waitUntil: "load" });
    const map = page.getByRole("region", { name: "Onyx payout replay" });
    await map.getByText("0.098 GNOT paid", { exact: true }).waitFor();
    await snapshot("home");
    if (process.env.RUBRIC_HOME_ONLY) continue;
    await audit("home");
    const overlay = map.getByRole("group", { name: "Car overlay checkpoints" });
    await button("HUD car overlay").click();
    await overlay.waitFor({ state: "hidden" });
    assert.equal(await button("HUD car overlay").getAttribute("aria-pressed"), "false");
    await button("HUD car overlay").click();
    await overlay.getByRole("button", { name: "02 · Submit" }).click();
    await map.getByText(/1,869,832/).waitFor();
    assert.equal(await button("Work submitted").getAttribute("aria-pressed"), "true");
    await button("03 · Payout").click();
    await button("Play Onyx replay").click();
    await map.getByText(/1,869,818/).waitFor();
    await button("Pause Onyx replay").click();
    await button("Play Onyx replay").click();
    await map.getByText(/1,869,832/).waitFor();
    await map.getByText(/1,869,834/).waitFor();
    await button("Play Onyx replay").waitFor();
    assert.equal(await button("03 · Payout").getAttribute("aria-pressed"), "true");
    await button("Next receipt").click();
    await map.getByText(/1,869,818/).waitFor();
    await button("Work submitted").click();
    await map.getByText(/1,869,832/).waitFor();
    await button("Next receipt").click();
    await map.getByText(/1,869,834/).waitFor();
    assert.equal(await map.getByRole("link").getAttribute("href"), "/v24/proof/a42395a0b7c94dcd8500fcd9613397c6");

    const practice = page.locator("#lights-out");
    await page.getByRole("link", { name: /Lights out · Test/ }).click();
    await practice.getByRole("img", { name: /Formula race car/ }).evaluate(img => img.decode());
    await snapshot("grid");
    const phase = name => practice.locator('[data-phase="' + name + '"]').waitFor({ timeout: 10000 });
    const times = practice.locator("dd");
    await button("Start practice").click();
    await button("Launch").click();
    await phase("early");
    assert.deepEqual(await times.allTextContents(), ["—", "—"]);
    await button("Try again").press("Space");
    await phase("waiting");
    await page.keyboard.press("Escape");
    await phase("cancelled");
    await button("Try again").click();
    await practice.locator('[data-lit="true"]').nth(4).waitFor();
    await snapshot("redlights");
    await phase("go");
    assert.equal(await practice.locator('[data-lit="true"]').count(), 0);
    if (mobile) await button("Launch").click();
    else await page.keyboard.press("Space");
    await phase("finished");
    const score = await times.first().innerText();
    assert.match(score, /^[1-9]\d* ms$/);
    assert.equal(await times.last().innerText(), score);
    await expectNoDrive(page);
    await engine.untouched();
    await button("Auto drive").click();
    await engine.audible();
    // Headless tabs can all be visible at once. Change only the visibility
    // inputs, then observe the real drive controls and output before reload.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true });
      Object.defineProperty(document, "visibilityState", { value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await button("Auto drive").waitFor({ timeout: 3000 });
    await engine.quiet();
    await page.reload();
    await practice.getByText(score, { exact: true }).waitFor();
    assert.deepEqual(await times.allTextContents(), ["—", score]);
    for (const [name, id] of [["Pit wall report", "pit-wall"], ["Lap timing CSV", "lap-times"], ["Stewards review", "stewards"]]) {
      assert.equal(await practice.getByRole("link", { name }).getAttribute("href"), "/v24/circuit?view=create&template=" + id);
    }

    const receipts = page.locator("#receipts");
    await receipts.evaluate(e => e.scrollIntoView({ block: "start" }));
    for (const [label, id, block, fee, recipient, amount] of [
      ["Reviewer", "c71da121c4964185aec5e8afa42cea84", "1,861,043", "0.002", "Worker", "0.098"],
      ["Refund", "85aed8e8eb9341f588ca98602a30bbd2", "1,858,853", "0", "Returned", "0.1"],
      ["AI payout", "a42395a0b7c94dcd8500fcd9613397c6", "1,869,834", "0.002", "Worker", "0.098"],
    ]) {
      await button(label).click();
      assert.equal(await button(label).getAttribute("aria-pressed"), "true");
      assert.equal(await receipts.getByRole("link", { name: /Inspect the Onyx/ }).getAttribute("href"), "/v24/proof/" + id);
      const tx = await receipts.getByRole("link", { name: new RegExp(block) }).getAttribute("href");
      assert.match(tx, /^https:\/\/rpc\.onyx\.testnets\.gno\.land\/tx\?hash=0x[a-f\d]{64}$/i);
      assert.deepEqual(await receipts.locator("dt").allTextContents(), ["Escrow", "Fee", recipient]);
      assert.deepEqual(await receipts.locator("dd").allTextContents(), ["0.1", fee, amount + " test GNOT"]);
    }
    await snapshot("receipts");
    const guide = page.getByRole("group", { name: "Jump to a sector" });
    await guide.getByRole("button", { name: "Starting grid" }).click();
    await page.keyboard.press("End");
    await guide.locator('[aria-current="step"][aria-label="Parc ferme"]').waitFor();
    assert.equal(await page.locator("#sector-07 .eyebrow").textContent(), "Sector 07 Parc ferme");
    assert.equal(await page.locator("#sector-07 .stage-link").getAttribute("href"), "/v24/telemetry");
    await snapshot("finish");
    await page.keyboard.press("ArrowLeft");
    await guide.locator('[aria-current="step"][aria-label="Finish line"]').waitFor();
    assert.equal(await page.locator("#sector-06 .stage-link").getAttribute("href"), "/v24/proof/a42395a0b7c94dcd8500fcd9613397c6");
    await page.keyboard.press("Home");
    await guide.locator('[aria-current="step"][aria-label="Starting grid"]').waitFor();
    await page.keyboard.press("ArrowRight");
    await guide.locator('[aria-current="step"][aria-label="Lock in"]').waitFor();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));

    const field = page.getByRole("combobox", { name: "Search tools, bounty IDs or transactions" });
    await button("Search tools and proofs").click();
    await field.fill("escaped & #");
    await field.press("ArrowDown");
    await snapshot("query");
    await field.press("Escape");
    await page.keyboard.press("Control+k");
    await field.fill("new bounty");
    await snapshot("search");
    await audit("search");
    await field.press("Enter");
    await page.waitForURL(base + "/v24/circuit?view=create");
    await page.getByLabel("Start from a template").selectOption({ label: "Documentation" });
    const tools = page.getByRole("navigation", { name: "Circuit tools" });
    if (mobile) {
      await tools.getByRole("link", { name: "New bounty" }).waitFor();
      await page.waitForFunction(() => document.querySelector(".dashboard-nav > div")?.scrollLeft > 0);
      const offset = await tools.locator(":scope > div").evaluate(e => e.scrollLeft);
      await button("Scroll tools left").click();
      assert.ok(await tools.locator(":scope > div").evaluate(e => e.scrollLeft) < offset);
      await button("Scroll tools right").click();
    }
    await page.getByLabel("Acceptance criteria", { exact: true }).fill("Contains exact text: CAR 25\nConfirm the tyre check.");
    await page.locator('input[name="amount"]').fill("0.1");
    await page.getByText("Check types", { exact: true }).click();
    await page.getByRole("button", { name: /Edit criterion 2/ }).click();
    const text = await page.locator("#bounty-criteria").evaluate(e => e.value.slice(e.selectionStart, e.selectionEnd));
    assert.equal(text, "Confirm the tyre check.");
    await button("Reward, complete").click();
    assert.equal(await page.evaluate(() => document.activeElement.name), "amount");
    assert.equal(await button("Seal and fund").isEnabled(), false);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await snapshot("create", true);
    await audit("create");
    await page.keyboard.press("Control+k");
    await field.fill("a42395a0b7c94dcd8500fcd9613397c6");
    await field.press("Enter");
    await page.waitForURL(base + "/v24/proof?search=a42395a0b7c94dcd8500fcd9613397c6");
    await page.goto(base + "/v25/proof");
    const rail = page.getByRole("list", { name: "On-chain receipts and signed review activity" });
    const stops = rail.getByRole("button");
    await stops.first().waitFor();
    assert.equal(await stops.count(), 9);
    const replay = page.getByRole("region", { name: "Race Replay" });
    await replay.getByText("00:00:00.000", { exact: true }).waitFor();
    await stops.first().press("End");
    await page.waitForFunction(() => document.querySelector('select[aria-label="Timeline event"]')?.value === "8" ||
      document.querySelector('ol[aria-label="On-chain receipts and signed review activity"] li:last-child [aria-current="step"]'));
    await replay.getByText("00:07:24.051", { exact: true }).waitFor();
    const tx = page.getByRole("link", { name: "Inspect transaction", exact: true }).first();
    assert.match(await tx.getAttribute("href"), /68c167d8b1a666f0a4c9ab9cc70ae3a20bdde00ba5115a2afac3ac38f04c3aee/i);
    await rail.evaluate(e => e.scrollIntoView({ block: "center" }));
    await snapshot("replay");
    await audit("panel");
    await stops.last().press("ArrowLeft");
    await button("Next event").click();
    await page.getByRole("link", { name: "View evidence", exact: true }).first().click();
    assert.ok(new URL(page.url()).hash.endsWith("-verdict"));
    await page.keyboard.press("Control+k");
    await field.fill("lights out");
    await field.press("Enter");
    await page.waitForURL(base + "/#lights-out");
    await practice.getByRole("link", { name: "Lap timing CSV" }).click();
    const presets = page.getByLabel("Start from a template");
    await presets.waitFor();
    assert.equal(await presets.inputValue(), "Lap timing CSV");
    assert.match(await page.locator("#bounty-criteria").inputValue(), /CSV columns: lap,s1_ms,s2_ms,s3_ms/);
    assert.equal(await page.locator('input[name="amount"]').inputValue(), "");
    await presets.selectOption({ label: "Pit wall report" });
    const title = page.getByLabel("Task title");
    assert.match(await title.inputValue(), /three-lap stint/);
    await title.fill("Review my qualifying stint");
    await presets.selectOption({ label: "Stewards review" });
    await button("Keep edits").click();
    assert.equal(await title.inputValue(), "Review my qualifying stint");
    await presets.selectOption({ label: "Stewards review" });
    await button("Replace").click();
    assert.match(await page.locator("#bounty-criteria").inputValue(), /screenshot showing the car/);
    assert.equal(await button("Seal and fund").isEnabled(), false);
    await checkDrive(browser, page.viewportSize(), issues);
    assert.deepEqual(issues, []);
    console.log("PASS", width, "launch to track, engine output and mute, manual drive, pause, reduced motion, stored best, racing templates, receipt comparison, sector keys, home replay, search, draft, panel, evidence, accessibility");
  } finally { await browser.close(); }
}
