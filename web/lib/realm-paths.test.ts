import { expect, it } from "vitest";
import { onyxV24Realm } from "./onyx-v24";
import { onyxV25Realm } from "./realm-release";
import { realmPaths, assertRouteNetwork, mainnetNetwork } from "./realm-paths";
import { mainnetRPC } from "./server/rpc";

it("keeps the original APIs as the default for every unversioned route", () => {
  for (const path of ["/", "/workflows", "/v240", "/v24-other", "/foo/v24/proof"]) {
    expect(realmPaths(path)).toEqual({ prefix: "", api: "/api/v2", circuitApi: "/api/circuit", v24: false, v25: false, mainnet: false });
  }
  for (const path of ["/v24", "/v24/circuit", "/v24/workflows", "/v24/passport/user"]) {
    expect(realmPaths(path)).toEqual({ prefix: "/v24", api: "/api/v24", circuitApi: "/api/v24/circuit", v24: true, v25: false, mainnet: false });
  }
});

it("blocks a wrong chain or a different realm before V24 wallet actions", () => {
  const net = { chainId: "onyx-1", realm: onyxV24Realm, explorer: "", rpc: "" };
  assertRouteNetwork(net, true);
  expect(() => assertRouteNetwork({ ...net, chainId: "gnoland-1" }, true)).toThrow(/Onyx V24/);
  expect(() => assertRouteNetwork({ ...net, realm: net.realm.slice(0, -4) }, true)).toThrow(/Onyx V24/);
});

it("keeps V25 wallet actions on the exact versioned route and network", () => {
  const net = { chainId: "onyx-1", realm: onyxV25Realm, explorer: "", rpc: "" };
  for (const path of ["/v25", "/v25/workflows", "/v25/proof/abc"]) {
    expect(realmPaths(path)).toEqual({ prefix: "/v25", api: "/api/v25", circuitApi: "/api/v25/circuit", v24: false, v25: true, mainnet: false });
  }
  for (const path of ["/v250", "/v25-suffix", "/other/v25"]) expect(realmPaths(path).v25).toBe(false);
  assertRouteNetwork(net, false, true);
  expect(() => assertRouteNetwork(net, false)).toThrow(/Onyx V25/);
  expect(() => assertRouteNetwork(net, true)).toThrow(/Onyx V25/);
  expect(() => assertRouteNetwork({ ...net, realm: onyxV24Realm }, false, true)).toThrow(/Onyx V25/);
  expect(() => assertRouteNetwork({ ...net, chainId: "gnoland-1" }, false, true)).toThrow(/Onyx V25/);
});

it("binds mainnet wallet operations to the exact chain, realm, RPC and explorer", () => {
  for (const path of ["/mainnet", "/mainnet/circuit", "/mainnet/proof/abc"]) {
    expect(realmPaths(path)).toEqual({
      prefix: "/mainnet", api: "/api/mainnet", circuitApi: "/api/mainnet/circuit", v24: false, v25: false, mainnet: true,
    });
  }
  for (const path of ["/mainnet-other", "/other/mainnet", "/v25/mainnet"]) expect(realmPaths(path).mainnet).toBe(false);
  expect(mainnetNetwork.rpc).toBe(mainnetRPC);
  assertRouteNetwork(mainnetNetwork, false, false, true);
  expect(() => assertRouteNetwork(mainnetNetwork, false)).toThrow(/mainnet/);
  for (const change of [
    { chainId: "onyx-1" }, { realm: onyxV25Realm }, { rpc: mainnetRPC + ".example" }, { explorer: "https://example.test" },
  ]) expect(() => assertRouteNetwork({ ...mainnetNetwork, ...change }, false, false, true)).toThrow(/mainnet/);
});
