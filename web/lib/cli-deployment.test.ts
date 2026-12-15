import { describe, expect, it } from "vitest";
import { checkVerifierDeployment, cliDeployment } from "../scripts/cli-deployment";
import { onyxV24Realm } from "./onyx-v24";
import { onyxV25Realm } from "./realm-release";
import { onyxRPC } from "./server/rpc";

const onyx = { chainId: "onyx-1", rpc: onyxRPC, realm: onyxV24Realm, explorer: "https://onyx.testnets.gno.land" };

describe("command-line deployment selection", () => {
  it("keeps original routes by default and leaves other arguments unchanged", () => {
    const args = ["--once", "--out=reports", "--provider=deterministic"];
    expect(cliDeployment(args)).toEqual({
      version: "V1", circuitApi: "/api/circuit", quorumApi: "/api/v2/quorum", args,
    });
    expect(cliDeployment(["--v24", ...args])).toEqual({
      version: "V24", circuitApi: "/api/v24/circuit", quorumApi: "/api/v24/quorum", args,
    });
    expect(cliDeployment(["json", "https://example.test", "task", "input", "--v24"]).args)
      .toEqual(["json", "https://example.test", "task", "input"]);
  });

  it("rejects malformed or ambiguous version flags", () => {
    for (const args of [["--v24=false"], ["--v24", "--v24"], ["--v24", "--v25"], ["--v25=no"], ["--v26"], ["--V24"]])
      expect(() => cliDeployment(args)).toThrow("--v24");
  });

  it("requires explicit V25 selection for the short panel route", () => {
    expect(cliDeployment(["--once", "--v25"])).toEqual({
      version: "V25", circuitApi: "/api/v25/circuit", quorumApi: "/api/v25/quorum", args: ["--once"],
    });
    const current = { ...onyx, realm: onyxV25Realm };
    checkVerifierDeployment(current, "V25");
    expect(() => checkVerifierDeployment(onyx, "V25")).toThrow("--v25");
    expect(() => checkVerifierDeployment(current, "V1")).toThrow("--v25");
  });

  it("requires matching independently configured chain and realm before verifier access", () => {
    expect(() => checkVerifierDeployment(onyx, "V24")).not.toThrow();
    expect(() => checkVerifierDeployment(onyx, "V1")).toThrow("--v24");
    const original = { ...onyx, realm: onyx.realm.slice(0, -4) };
    expect(() => checkVerifierDeployment(original, "V1")).not.toThrow();
    expect(() => checkVerifierDeployment(original, "V24")).toThrow("--v24");
    for (const chainId of ["gnoland-1", "dev"])
      expect(() => checkVerifierDeployment({ ...onyx, chainId }, "V24")).toThrow("--v24");
  });
});
