import type { RubricVersion } from "../lib/agent-sdk";
import type { CircuitNetwork } from "../lib/circuit";
import { onyxV24Realm } from "../lib/onyx-v24";
import { realmPaths } from "../lib/realm-paths";

/** Select application routes independently of the verifier's operator-configured chain. */
export function cliDeployment(args: string[]) {
  const flags = args.filter(arg => /^--v\d/i.test(arg));
  if (flags.length > 1 || flags.some(arg => arg !== "--v24"))
    throw new Error("Use --v24 once without a value, or omit it for the original API.");
  const version: RubricVersion = flags.length ? "V24" : "V1";
  const routes = realmPaths(version === "V24" ? "/v24" : "/");
  return {
    version,
    args: args.filter(arg => arg !== "--v24"),
    circuitApi: routes.circuitApi,
    quorumApi: routes.api + "/quorum",
  };
}

export function checkVerifierDeployment(net: CircuitNetwork, version: RubricVersion) {
  if (version === "V24" && (net.chainId !== "onyx-1" || net.realm !== onyxV24Realm))
    throw new Error("--v24 requires the operator-configured onyx-1 network and exact Onyx V24 realm.");
  if (version === "V1" && net.chainId === "onyx-1" && net.realm === onyxV24Realm)
    throw new Error("Select --v24 to use the configured Onyx V24 realm.");
}
