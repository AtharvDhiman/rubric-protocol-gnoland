import { expect, it } from "vitest";
import { onyxV24Realm } from "./onyx-v24";
import { realmPaths, assertRouteNetwork } from "./realm-paths";

it("keeps the original APIs as the default for every unversioned route", () => {
  for (const path of ["/", "/workflows", "/v240", "/v24-other", "/foo/v24/proof"]) {
    expect(realmPaths(path)).toEqual({ prefix: "", api: "/api/v2", circuitApi: "/api/circuit", v24: false });
  }
  for (const path of ["/v24", "/v24/circuit", "/v24/workflows", "/v24/passport/user"]) {
    expect(realmPaths(path)).toEqual({ prefix: "/v24", api: "/api/v24", circuitApi: "/api/v24/circuit", v24: true });
  }
});

it("blocks a wrong chain or a different realm before V24 wallet actions", () => {
  const net = { chainId: "onyx-1", realm: onyxV24Realm, explorer: "", rpc: "" };
  assertRouteNetwork(net, true);
  expect(() => assertRouteNetwork({ ...net, chainId: "gnoland-1" }, true)).toThrow(/Onyx V24/);
  expect(() => assertRouteNetwork({ ...net, realm: net.realm.slice(0, -4) }, true)).toThrow(/Onyx V24/);
});
