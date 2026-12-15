import { onyxV24Realm } from "./onyx-v24";
import { realmPaths } from "./realm-paths";

export const onyxPayoutPath = "/proof/c9290d29d5304349a18bd709e74a9262";
export const publicRepository = "https://github.com/AtharvDhiman/rubric-protocol-gnoland";

/** A public entry can choose the current app. Every explicit bounty URL keeps its original realm. */
export function navigationPrefix(path: string, defaultV24: boolean) {
  // V25 is a read-only replay. New work from its header belongs on V24.
  return defaultV24 && (path === "/" || path === "/demo" || path === "/v25/proof") ? "/v24" : realmPaths(path).prefix;
}

export function demoLinks(v24: boolean) {
  const prefix = v24 ? "/v24" : "";
  const realm = v24 ? onyxV24Realm : onyxV24Realm.replace(/\/v24$/, "");
  return {
    circuit: prefix + "/circuit",
    health: "/api" + prefix + "/circuit/health",
    payout: v24 ? "/v24/proof/a42395a0b7c94dcd8500fcd9613397c6" : onyxPayoutPath,
    gnoweb: realm.replace("gno.land/", "https://onyx.testnets.gno.land/"),
  };
}
