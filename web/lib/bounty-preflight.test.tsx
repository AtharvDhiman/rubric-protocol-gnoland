import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FundingPreview, TaskGuidance, WalletCheck } from "../components/BountyPreflight";
import { artifactLimit } from "./artifact-data";
import { bountyQuote, evidenceRoute, hasImageDigest, imageDigest, walletQuote, withImageDigest } from "./bounty-preflight";
import { maxSubmission, type RealmConfig, type TaskView } from "./circuit";

const config: RealmConfig = {
  admin: "admin", verifier: "verifier", feeRecipient: "treasury", maxBounty: 100_000, paused: false,
  feeBps: 200, grace: 604800, challengeWindow: 86400,
};

describe("bounty signing preview", () => {
  it("uses the actual cap, including small amounts, and truncates fees to whole ugnot", () => {
    expect(bountyQuote("", 100_000, 200).placeholder).toBe("0.1");
    expect(bountyQuote("", 8, 200).placeholder).toBe("0.000008");
    expect(bountyQuote("0.1", 100_000, 200).payment).toEqual({ amount: 100_000, fee: 2000, net: 98000 });
    expect(bountyQuote("0.000049", 100, 200).payment).toEqual({ amount: 49, fee: 0, net: 49 });
    for (const input of ["1.5", "0.100001", "0.0000001", "1e-4", "-1", "0"]) {
      const quote = bountyQuote(input, 100_000, 200);
      expect(quote.payment).toBeNull();
      expect(quote.error).toBeTruthy();
    }
  });

  it("separates storage and gas reserves from the actual bounty and payout", () => {
    const funds = { balance: 5_020_000, fee: 20_000 };
    expect(walletQuote(funds, 100_000)).toEqual({ minimum: 5_120_000, shortfall: 100_000 });
    expect(walletQuote(funds, 0)).toEqual({ minimum: 5_020_000, shortfall: 0 });
    expect(walletQuote(null, 100_000)).toBeNull();
    const output = renderToStaticMarkup(<FundingPreview config={config} address="poster" funds={funds}
      quote={bountyQuote("0.1", config.maxBounty, config.feeBps)} challenge criteria={["Provide a screenshot."]} />);
    for (const text of ["5.12 GNOT", "0.1 more GNOT", "0.098", "0.002 GNOT", "different wallet", "24 hours", "inspect the image"])
      expect(output).toContain(text);
    expect(renderToStaticMarkup(<WalletCheck funds={null} address="" />)).toContain("Connect Adena");
    expect(renderToStaticMarkup(<WalletCheck funds={null} address="wallet" />)).toContain("Balance unavailable");
  });

  it("uses the same inspection policy as the verifier", () => {
    expect(evidenceRoute(["Provide a screenshot."])).toBe("visual");
    expect(evidenceRoute(["Visit the submitted website."])).toBe("inspection");
    expect(evidenceRoute(["Explain how to take a screenshot."])).toBe("model");
    expect(evidenceRoute(["Contains exact text: screenshot", "JSON field: total = 10"])).toBe("rules");
    expect(evidenceRoute(["  "])).toBeNull();
  });

  it("explains unavailable actions and distinguishes review, payout and refund", () => {
    const guidance = (status: TaskView["status"], reviewable = false, now = 50) => renderToStaticMarkup(
      <TaskGuidance config={config} address={reviewable ? "reviewer" : "creator"}
        task={{ status, poster: "creator", amount: 100_000, deadline: 200 } as TaskView}
        sealedVerifier={false} now={now} reviewable={reviewable} />);
    expect(guidance("OPEN")).toContain("different wallet");
    expect(guidance("HELD")).toContain("independent reviewer");
    expect(guidance("HELD", true)).toContain("Assess each clause");
    expect(guidance("HELD", false, 605000)).toContain("reclaim");
    expect(guidance("SETTLED")).toContain("0.098 GNOT");
    expect(guidance("REFUNDED")).toContain("0.1 GNOT");
  });
});

describe("local image comparison", () => {
  it("hashes original bytes and adds only the approved digest to public text", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
    const digest = await imageDigest(new File([png], "private.PNG"));
    expect(digest).toBe(createHash("sha256").update(png).digest("hex"));
    const text = withImageDigest("Public evidence", digest);
    expect(text).toBe(`Public evidence\nImage SHA-256 ${digest}`);
    expect(hasImageDigest(text!, digest)).toBe(true);
    expect(hasImageDigest(digest + "a", digest)).toBe(false);
    expect(hasImageDigest("SHA-256: " + digest.toUpperCase(), digest)).toBe(true);
    expect(withImageDigest(text!, digest)).toBeNull();
    expect(withImageDigest("x".repeat(maxSubmission), digest)).toBeNull();
  });
  it("rejects bad image headers, renamed text and excessive file sizes", async () => {
    await expect(imageDigest(new File(["invalid"], "sample.jpg"))).rejects.toThrow(/header/);
    await expect(imageDigest(new File(["text"], "sample.txt"))).rejects.toThrow(/PNG/);
    await expect(imageDigest(new File([new Uint8Array(artifactLimit + 1)], "large.png"))).rejects.toThrow(/1 MB/);
  });
});
