import { onyxV24Realm } from "./onyx-v24";
import { isV25Realm } from "./realm-release";
import type { CircuitNetwork } from "./circuit";

const primary = { prefix: "", api: "/api/v2", circuitApi: "/api/circuit", v24: false, v25: false } as const;
const onyx = { prefix: "/v24", api: "/api/v24", circuitApi: "/api/v24/circuit", v24: true, v25: false } as const;
const current = { prefix: "/v25", api: "/api/v25", circuitApi: "/api/v25/circuit", v24: false, v25: true } as const;

export function realmPaths(path: string) {
  if (path === "/v25" || path.startsWith("/v25/")) return current;
  return path === "/v24" || path.startsWith("/v24/") ? onyx : primary;
}

export function assertRouteNetwork(net: CircuitNetwork, v24: boolean, v25 = false) {
  if ((v25 && (!net || !isV25Realm(net))) || (!v25 && net && isV25Realm(net)))
    throw new Error("The Onyx V25 realm does not match this route. Reload before signing.");
  if (v24 && (net?.chainId !== "onyx-1" || net.realm !== onyxV24Realm))
    throw new Error("The server did not return the expected Onyx V24 realm. Reload before signing.");
}
