import { describe, expect, it, vi } from "vitest";
import { hashRubricHex, hashSubmissionHex } from "../hash";
import { confirmGnoDeployment, confirmGnoEvent, livePackage, publicSourceDigest, publicStateValue } from "./gno-evidence";
import { runVerification, securityObservations, verificationPolicy } from "./verification-policy";

vi.mock("./gno-evidence", () => ({
  confirmGnoDeployment: vi.fn(), confirmGnoEvent: vi.fn(), livePackage: vi.fn(),
  publicSourceDigest: vi.fn(), publicStateValue: vi.fn(),
}));

const path = "gno.land/r/demo/proofcircuit";
const workerAddress = "g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0";
const tx = "a".repeat(64);
const source = "b".repeat(64);
const evaluate = (clauses: string[], content: string) =>
  runVerification({ title: "Sealed evidence", clauses }, { content, workerAddress }, { provider: "gemini" });

describe("hybrid evidence policy", () => {
  it("binds trace metadata and handles deterministic JSON and CSV outcomes", async () => {
    const clauses = ["JSON field: ready = true", "JSON field: count = 3"];
    const content = '{"ready":true,"count":3}';
    const report = await evaluate(clauses, content);
    expect(report.outcome).toBe("approved");
    expect(report.published.trace).toMatchObject({ policy: verificationPolicy,
      rubricHash: hashRubricHex({ title: "Sealed evidence", clauses }), submissionHash: hashSubmissionHex(content),
      criteria: [{ adapter: "json", state: "pass" }, { adapter: "json", state: "pass" }] });
    const bad = await evaluate(["CSV unique: id"], "id,value\na,1\na,2");
    expect(bad.outcome).toBe("rejected");
    expect(bad.published.trace?.criteria[0]).toMatchObject({ adapter: "csv", state: "fail" });
  });

  it("routes contradictory and unsupported criteria to manual review", async () => {
    const report = await evaluate(["JSON field: ready = true", "JSON field: ready = false", "GitHub unsupported rule"],
      '{"ready":true}');
    expect(report.outcome).toBe("needs_manual_review");
    expect(report.published.trace?.findings?.filter(item => item.agent === "technical").map(item => item.status))
      .toEqual(["uncertain", "uncertain", "uncertain"]);
    expect(securityObservations("File label\u202E")).toContain("Hidden control or directional characters");
  });

  it("accepts only the sealed live package, source digest and state result", async () => {
    vi.mocked(livePackage).mockResolvedValue({ path, chainId: "dev", status: "live" });
    vi.mocked(publicSourceDigest).mockResolvedValue(source);
    vi.mocked(publicStateValue).mockResolvedValue(7);
    const rules = [`Gno live package: ${path}`, `Gno source SHA-256: ${path} proofcircuit.gno ${source}`,
      `Gno state: ${path} stats running = 7`];
    expect((await evaluate(rules, "Gno package: " + path)).outcome).toBe("approved");
    vi.mocked(publicSourceDigest).mockResolvedValue(tx);
    vi.mocked(publicStateValue).mockRejectedValue(new Error("RPC offline"));
    const changed = await evaluate(rules, "Gno package: " + path);
    expect(changed.outcome).toBe("needs_manual_review");
    expect(changed.clauses.map(row => row.status)).toEqual(["pass", "uncertain", "uncertain"]);
    expect((await evaluate([rules[0]], "Gno package: gno.land/r/demo/other")).outcome).toBe("needs_manual_review");
    expect((await evaluate([`Gno state: ${path} stats running = {"nested":1}`], "Gno package: " + path)).outcome)
      .toBe("needs_manual_review");
  });

  it("checks deployment receipts, exact event attributes and bounded Gno workload", async () => {
    vi.mocked(confirmGnoDeployment).mockResolvedValue(null);
    vi.mocked(confirmGnoEvent).mockResolvedValue({ chainId: "onyx-1", path, tx, height: 1, event: "Seal",
      attribute: { key: "status", value: "ok" } });
    const report = await evaluate([`Gno deployment: ${path}`, `Gno event: ${path} Seal status=ok`,
      "Gno invalid rule", `Gno event: ${path} SubmitWork`], "Gno transaction: " + tx);
    expect(report.outcome).toBe("needs_manual_review");
    expect(report.clauses.map(row => row.status)).toEqual(["uncertain", "pass", "uncertain", "uncertain"]);
    expect(confirmGnoDeployment).toHaveBeenCalledWith(path, tx);
    expect(confirmGnoEvent).toHaveBeenCalledWith(expect.any(String), path, "Seal", tx, undefined, { key: "status", value: "ok" });
    expect(report.clauses[3].reason).toMatch(/at most three/);
  });
});
