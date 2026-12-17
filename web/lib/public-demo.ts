import { onyxV24Realm } from "./onyx-v24";
import { realmPaths } from "./realm-paths";
import { onyxRelease, onyxV25Realm } from "./realm-release";

export const onyxPayoutPath = "/proof/c9290d29d5304349a18bd709e74a9262";
export const publicRepository = "https://github.com/AtharvDhiman/rubric-protocol-gnoland";

/** A public entry can choose the current app. Every explicit bounty URL keeps its original realm. */
export function navigationPrefix(path: string, defaultV24: boolean) {
  if (path === "/" || path === "/demo" || path === "/v25/proof")
    return defaultV24 ? (onyxRelease() === "v24" ? "/v24" : "/v25") : "";
  return realmPaths(path).prefix;
}

export function scopedHref(prefix: string, target: string) {
  if (target.startsWith("/#")) return target;
  if (prefix === "/mainnet" && !/^\/(?:circuit|proof|workflows)(?:[/?#]|$)/.test(target)) return target;
  return prefix + target + (prefix === "/v25" && target === "/proof" ? "?search=" : "");
}

export function demoLinks(v24: boolean) {
  const prefix = navigationPrefix("/", v24);
  const realm = prefix === "/v25" ? onyxV25Realm : v24 ? onyxV24Realm : onyxV24Realm.replace(/\/v24$/, "");
  return {
    prefix,
    realm,
    label: prefix === "/v25" ? "Onyx V25" : "Onyx V24",
    circuit: prefix + "/circuit",
    health: "/api" + prefix + "/circuit/health",
    // Keep the Adena example and its realm link on the deployment that paid it.
    payout: v24 ? "/v24/proof/a42395a0b7c94dcd8500fcd9613397c6" : onyxPayoutPath,
    proofRealm: (v24 ? onyxV24Realm : realm).replace("gno.land/", "https://onyx.testnets.gno.land/"),
    gnoweb: realm.replace("gno.land/", "https://onyx.testnets.gno.land/"),
  };
}
