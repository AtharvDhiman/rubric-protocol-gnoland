import { createHash } from "node:crypto";
import { resolvePublicAddresses, readPinned } from "../lib/server/pinned-https";
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import axe from "axe-core";
import { validateRemoteHttpsUrl } from "../lib/server/remote-guard";

function argFlag(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function run() {
  const source = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!source) {
    throw new Error(
      "Usage: inspect-browser-evidence <https-url> [--text=expected] [--selector=css] [--screenshot=out.png]",
    );
  }
  const expectedText = argFlag("text") ?? "";
  const selector = argFlag("selector") ?? "";
  const screenshotPath = argFlag("screenshot") ?? "";

  const url = validateRemoteHttpsUrl(source);
  const [pinned] = await resolvePublicAddresses(url.hostname);

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || "chrome",
    headless: true,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND", "--disable-quic", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
  });
  try {
    // Ephemeral incognito context with no stored cookies/credentials
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false, viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    let requestCount = 0;
    let blockedRequests = 0;
    const consoleErrors: string[] = [];

    // Fulfil requests ourselves. Chromium must never re-resolve or follow a redirect.
    await context.routeWebSocket("**/*", socket => socket.close());
    await context.route("**/*", async route => {
      const req = route.request();
      requestCount++;
      try {
        const parsed = validateRemoteHttpsUrl(req.url());
        if (requestCount > 25 || req.method() !== "GET" || parsed.origin !== url.origin)
          throw new Error("Out of scope");
        const result = await readPinned(parsed, pinned, "browser");
        await route.fulfill({
          status: result.code, body: result.data, contentType: result.kind,
          headers: { "Content-Security-Policy": (result.headers["content-security-policy"] ? result.headers["content-security-policy"] + ", " : "") + "base-uri 'self'; frame-src 'none'; object-src 'none'; form-action 'none'; worker-src 'none'" },
        });
      } catch {
        blockedRequests++;
        await route.abort().catch(() => undefined);
      }
    });

    page.on("console", (msg) => {
      if (msg.type() === "error" && consoleErrors.length < 20) consoleErrors.push(msg.text().slice(0, 200));
    });
    page.on("pageerror", (err) => {
      if (consoleErrors.length < 20) consoleErrors.push(err.message.slice(0, 200));
    });

    const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 15_000 });
    if (new URL(page.url()).origin !== url.origin) throw new Error("Unexpected navigation.");
    const status = response?.status() ?? 0;
    const title = await page.title();
    const visibleText = await page.evaluate(() => (document.body?.innerText ?? "").slice(0, 50_000));
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    const selectorPresent = selector ? (await page.locator(selector).count()) > 0 : null;

    await page.evaluate(axe.source);
    const a11yViolations = await page.evaluate(async () => {
      const res = await (globalThis as unknown as { axe: { run: (doc: Document, opts: unknown) => Promise<{ violations: { id: string }[] }> } }).axe.run(
        document,
        { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } },
      );
      return res.violations.map((v) => v.id);
    });

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

    let screenshotDigest = "";
    if (screenshotPath) {
      const shot = await page.screenshot({ fullPage: false });
      screenshotDigest = createHash("sha256").update(shot).digest("hex");
      await writeFile(screenshotPath, shot);
    }

    const digest = createHash("sha256")
      .update(JSON.stringify({ url: url.href, status, title, visibleText }))
      .digest("hex");

    const checks: { rule: string; status: "pass" | "fail"; detail: string }[] = [
      { rule: "HTTP status 2xx", status: status >= 200 && status < 300 ? "pass" : "fail", detail: `Status ${status}` },
      { rule: "Console errors", status: consoleErrors.length === 0 ? "pass" : "fail", detail: `${consoleErrors.length} error(s)` },
      { rule: "Responsive overflow", status: !desktopOverflow && !mobileOverflow ? "pass" : "fail", detail: `desktop=${desktopOverflow}, mobile=${mobileOverflow}` },
      { rule: "Accessibility (WCAG A/AA)", status: a11yViolations.length === 0 ? "pass" : "fail", detail: a11yViolations.length ? a11yViolations.join(", ") : "0 violations" },
    ];
    if (expectedText) {
      const found = visibleText.includes(expectedText);
      checks.push({ rule: `Visible text: ${expectedText}`, status: found ? "pass" : "fail", detail: found ? "Found" : "Missing" });
    }
    if (selector) {
      checks.push({ rule: `Selector: ${selector}`, status: selectorPresent ? "pass" : "fail", detail: selectorPresent ? "Found" : "Missing" });
    }

    console.log(
      JSON.stringify(
        {
          version: 2,
          evidenceId: digest,
          sha256: digest,
          evidenceType: "browser-dom",
          source: url.href,
          capturedAt: new Date().toISOString(),
          adapterVersion: "rubric-isolated-browser/1",
          verificationPolicy: "rubric-evidence-v2",
          privacy: "public",
          availability: "observed",
          findings: [
            { label: "Title", value: title.slice(0, 160) },
            { label: "HTTP status", value: status },
            { label: "Requests allowed / blocked", value: `${requestCount - blockedRequests} / ${blockedRequests}` },
            { label: "Console errors", value: consoleErrors.length },
            { label: "WCAG A/AA violations", value: a11yViolations.length },
            { label: "Desktop / mobile overflow", value: `${desktopOverflow} / ${mobileOverflow}` },
            ...(screenshotDigest ? [{ label: "Screenshot SHA-256", value: screenshotDigest }] : []),
          ],
          checks,
          limitations: [
            "Executed in an ephemeral isolated headless Chromium profile with up to 25 same-origin, pinned HTTPS GETs. Redirects, third-party assets, service workers and sockets are blocked. Results can differ from a normal visit.",
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : "Isolated browser verification failed.");
  process.exitCode = 1;
});
