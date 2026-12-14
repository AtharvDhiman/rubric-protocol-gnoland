import { onyxV24Realm } from "./onyx-v24";
import type { CircuitNetwork } from "./circuit";

const primary = { prefix: "", api: "/api/v2", circuitApi: "/api/circuit", v24: false } as const;
const onyx = { prefix: "/v24", api: "/api/v24", circuitApi: "/api/v24/circuit", v24: true } as const;

export function realmPaths(path: string) {
  return path === "/v24" || path.startsWith("/v24/") ? onyx : primary;
}

export function assertRouteNetwork(net: CircuitNetwork, v24: boolean) {
  if (v24 && (net?.chainId !== "onyx-1" || net.realm !== onyxV24Realm))
    throw new Error("The server did not return the expected Onyx V24 realm. Reload before signing.");
}
