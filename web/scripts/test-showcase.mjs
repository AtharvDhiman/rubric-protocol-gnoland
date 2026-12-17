import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";

let site = process.env.RUBRIC_BROWSER_URL;
let local, app;
const browser = await chromium.launch({ channel: "chrome" });
try {
  if (!site) {
    const { default: next } = await import("next");
    app = next({ dev: false });
    await app.prepare();
    local = createServer(app.getRequestHandler()).listen(0, "127.0.0.1");
    await once(local, "listening");
    site = "http://127.0.0.1:" + local.address().port;
  }
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const response = await page.goto(new URL("/showcase", site).href, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200);
  // Click at the first opportunity so server-rendered, inert controls fail the test.
  const jump = page.getByRole("button", { name: /Mainnet payout/ });
  await jump.click();
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return video && !video.paused && video.currentTime > 112 && video.videoWidth === 1920;
  });
  const player = page.locator("video");
  const info = await player.evaluate(video => {
    video.pause();
    for (const track of video.textTracks) track.mode = "hidden";
    return [video.videoHeight, Math.round(video.duration * 10), video.textTracks.length];
  });
  assert.deepEqual(info, [1080, 2035, 2]);
  await page.waitForFunction(() => [...document.querySelector("video").textTracks].every(t => t.cues?.length === 60));
  assert.equal(await jump.getAttribute("aria-current"), "true");
  assert.equal(await page.getByRole("navigation", { name: "Proofs in this film" }).getByRole("link").count(), 4);
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  assert.deepEqual(errors, []);
  console.log("PASS Chrome, first-click seek, both timed text tracks, four proofs, mobile and desktop");
} finally {
  await browser.close();
  local?.close();
  await app?.close();
}
