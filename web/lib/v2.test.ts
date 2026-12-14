import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBundle } from "./proof";
import { replayEvents } from "./race-replay";
import { auditDraft, rubricQuality, suggestCriteria } from "./workbench";
import { checkJsonCriterion } from "./v2-evidence";
import { confirmGnoEvent } from "./server/gno-evidence";
import { runVerification } from "./server/verification-policy";
import { publicIssue } from "./server/github-evidence";

describe("V2 evidence and operator tools", () => {
  const rubric = { title: "Release notes", clauses: ["Contains exact text: setup", "JSON field: ready = true"] };

  it("provides private, repeatable findings and flags repeated or subjective clauses", () => {
    expect(auditDraft(rubric, '{"ready":true,"notes":"setup"}').map(row => row.status)).toEqual(["pass", "pass"]);
    expect(auditDraft(rubric, "setup").map(row => row.status)).toEqual(["pass", "uncertain"]);
    expect(suggestCriteria("Setup guide\nSetup guide")).toEqual(["Provide Setup guide and show how it was checked."]);
    expect(rubricQuality({ title: "Review", clauses: ["Make it good", "Make it good"] }).score).toBe(0);
  });

  it("guards ambiguous or inexact JSON fields", () => {
    expect(checkJsonCriterion("JSON field: ready = true", '{"ready":true,"ready":false}').status).toBe("uncertain");
    expect(checkJsonCriterion("JSON field: count = 9007199254740993", '{"count":9007199254740992}').status).toBe("uncertain");
    expect(checkJsonCriterion("JSON field: ready = true", '{"ready":"true"}').status).toBe("fail");
  });

  it("uses bounded deterministic adapters and records decisions without contacting a model", async () => {
    const status = await runVerification(rubric, {content: '{"ready":true,"notes":"setup"}', workerAddress: ""}, {
      ask: async () => { throw new Error("A deterministic task must not call the provider."); },
    });
    expect(status.outcome).toBe("approved");
    expect(status.published.trace).toMatchObject({
      policy: "rubric-hybrid-v2.1", criteria: [
        { adapter: "literal", state: "pass" }, { adapter: "json", state: "pass" },
      ],
    });
    expect(status.published.trace?.findings?.map(row => row.agent)).toContain("technical");
    const unsupported = await runVerification({ title: "Evidence", clauses: ["GitHub unsupported check: owner/repo"] },
      { content: "It passed.", workerAddress: "" }, {});
    expect(unsupported.outcome).toBe("needs_manual_review");
  });

  it("matches the sealed package and successful event to the actual transaction bytes", async () => {
    const bytes = Buffer.from("example signed bytes");
    const hash = createHash("sha256").update(bytes).digest("hex");
    const path = "gno.land/r/demo/work";
    const source = (chainId: string, eventPath: string, error?: string) =>
      async <T>(request: string) => {
        if (request.startsWith("tx?")) return { height: "14" } as T;
        if (request.startsWith("block?")) return {
          block: { header: { chain_id: chainId, height: "14" }, data: { txs: [bytes.toString("base64")] } },
        } as T;
        return { height: "14", results: { deliver_tx: [
          { ResponseBase: { Error: error, Events: [{ "@type": "/tm.Event", type: "Sealed", pkg_path: eventPath }] } },
        ] } } as T;
      };
    expect(await confirmGnoEvent("onyx-1", path, "Sealed", hash, source("onyx-1", path))).toMatchObject({ height: 14 });
    expect(await confirmGnoEvent("onyx-1", path, "Sealed", hash, source("onyx-1", path, "failed"))).toBeNull();
    expect(await confirmGnoEvent("onyx-1", path, "Sealed", hash, source("onyx-1", "gno.land/r/demo/other"))).toBeNull();
    expect(await confirmGnoEvent("onyx-1", path, "Sealed", "a".repeat(64), source("onyx-1", path))).toBeNull();
    await expect(confirmGnoEvent("onyx-1", path, "Sealed", hash, source("gnoland-1", path))).rejects.toThrow("configured chain");
  });

  it("replays only the observed receipts for an imported local archive", () => {
    const bundle = parseBundle(JSON.parse(readFileSync(new URL("../../docs/local-challenge-proof.json", import.meta.url), "utf8")));
    if (!bundle) throw new Error("Cannot parse the committed fixture.");
    const events = replayEvents(bundle);
    expect(events.map(event => event.receipt?.method)).toEqual(["Seal", "SubmitWork", "ProposeVerdict", "OpenDispute", "RecordVerdict"]);
  });

  it("imports only an exact public GitHub issue via the fixed API origin", async () => {
    const visited: string[] = [];
    const fetcher = async (url: RequestInfo | URL) => {
      visited.push(String(url));
      return Response.json({ title: "Document build", body: "Describe the build", state: "open", number: 2 });
    };
    expect(await publicIssue("https://github.com/owner/repo/issues/2", fetcher)).toMatchObject({ number: 2 });
    expect(await publicIssue("https://github.com.evil.example/owner/repo/issues/2", fetcher)).toBeNull();
    expect(await publicIssue("https://github.com/owner/repo/issues/2?redirect=somewhere", fetcher)).toBeNull();
    expect(visited).toEqual(["https://api.github.com/repos/owner/repo/issues/2"]);
  });
});
