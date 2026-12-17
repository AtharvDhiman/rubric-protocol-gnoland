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
  assert.equal(await player.getAttribute("src"), await page.getByRole("link", { name: /Download MP4/ }).getAttribute("href"));
  const info = await player.evaluate(video => {
    video.pause();
    for (const track of video.textTracks) track.mode = "hidden";
    return [video.videoHeight, Math.round(video.duration * 10), video.textTracks.length];
  });
  assert.deepEqual(info, [1080, 2035, 2]);
  await page.waitForFunction(() => [...document.querySelector("video").textTracks].every(t => t.cues?.length === 60));
  assert.equal(await jump.getAttribute("aria-current"), "true");
  await page.getByText("Playback stats", { exact: true }).click();
  const details = page.locator("details").filter({ hasText: "Playback stats" });
  await details.getByText(/total frames/).waitFor();
  const counters = await player.evaluate(v => {
    const q = v.getVideoPlaybackQuality();
    return [q.totalVideoFrames, q.droppedVideoFrames];
  });
  const summary = await details.textContent();
  assert.ok(summary.includes(`${counters[0]} total frames · ${counters[1]} dropped`));
  assert.match(summary, /1920 × 1080 · 1×/);
  assert.match(summary, /Seeks 1/);
  await page.getByText("Playback stats", { exact: true }).click();
  // A fullscreen seek should leave the hidden chapter list alone until exit.
  await player.evaluate(video => video.requestFullscreen());
  await page.waitForFunction(() => document.fullscreenElement === document.querySelector("video"));
  await player.evaluate(video => new Promise(resolve => {
    video.addEventListener("seeked", () => resolve(true), { once: true });
    video.currentTime = 183;
  }));
  assert.equal(await jump.getAttribute("aria-current"), "true");
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => document.querySelector('button[aria-current="true"]')?.textContent.includes("Roadmap"));
  await page.getByText("Playback stats", { exact: true }).click();
  await details.getByText(/Seeks 2/).waitFor();
  await page.getByText("Playback stats", { exact: true }).click();
  const fullscreen = page.getByRole("button", { name: "Play fullscreen" });
  // Escaping during surface setup must not start playback behind the page.
  await fullscreen.click();
  await page.waitForFunction(() => document.fullscreenElement === document.querySelector("video").parentElement);
  assert.equal(await player.evaluate(v => getComputedStyle(v).contain), "strict");
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForFunction(() => !document.fullscreenElement);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
  assert.equal(await player.evaluate(v => v.paused), true);
  await fullscreen.click();
  await page.waitForFunction(() => {
    const video = document.querySelector("video");
    return document.fullscreenElement === video.parentElement && video.currentTime > 183.4 && !video.paused;
  });
  await player.evaluate(video => video.pause());
  await page.getByRole("button", { name: "Exit fullscreen" }).click();
  await page.waitForFunction(() => !document.fullscreenElement);
  assert.equal(await player.evaluate(video => video.controlsList.contains("nofullscreen")), false);
  await page.getByText("Playback stats", { exact: true }).click();
  await details.getByText(/Longest fullscreen animation interval/).waitFor();
  const after = await player.evaluate(v => {
    const q = v.getVideoPlaybackQuality();
    return [q.totalVideoFrames, q.droppedVideoFrames, v.playbackRate];
  });
  assert.ok(after[0] > counters[0] && after[1] >= counters[1]);
  assert.equal(after[2], 1);
  assert.ok((await details.textContent()).includes(`${after[0]} total frames · ${after[1]} dropped`));
  // Starting from zero leaves the media clock stopped until lights out.
  await player.evaluate(v => new Promise(resolve => {
    v.addEventListener("seeked", () => resolve(true), { once: true });
    v.currentTime = 0;
  }));
  const skip = page.getByRole("button", { name: "Skip countdown" });
  await fullscreen.click();
  await skip.waitFor();
  assert.ok(await player.evaluate(v => v.paused && v.currentTime === 0));
  await page.evaluate(() => document.exitFullscreen());
  await skip.waitFor({ state: "detached" });
  await fullscreen.click();
  await skip.click();
  await page.waitForFunction(() => !document.querySelector("video").paused);
  await skip.waitFor({ state: "detached" });
  await player.evaluate(v => v.pause());
  await page.evaluate(() => document.exitFullscreen());
  await player.evaluate(v => new Promise(resolve => {
    v.addEventListener("seeked", () => resolve(true), { once: true });
    v.currentTime = 0;
  }));
  await fullscreen.click();
  await page.getByText("Lights out in 1", { exact: true }).waitFor();
  assert.ok(await player.evaluate(v => v.paused && v.currentTime === 0));
  await page.waitForFunction(() => document.querySelector("video").currentTime > 0);
  await player.evaluate(v => v.pause());
  await page.evaluate(() => document.exitFullscreen());
  assert.equal(await page.getByRole("navigation", { name: "Proofs in this film" }).getByRole("link").count(), 4);
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  }
  assert.deepEqual(errors, []);
  console.log("PASS Chrome, fullscreen warmup and cancellation, native fullscreen seek, chapter sync, cumulative frame counters, animation timing, both timed text tracks, four proofs, mobile and desktop");
} finally {
  await browser.close();
  local?.close();
  await app?.close();
}
