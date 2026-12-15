import type { CircuitNetwork, RealmConfig } from "./circuit";
import { onyxV24Realm } from "./onyx-v24";

export const onyxV25Realm = onyxV24Realm.replace(/\/v24$/, "/v25");
export const onyxV25FirstBlock = 1871960;
export const onyxLegacyRealm = onyxV24Realm.replace(/\/v24$/, "");
export const onyxOperator = "g10aemzp43red4jr8j2074a4s2vyq06az7t9qg0j";
export const onyxAdmin = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";

// This build setting selects the public entry points. It never changes the
// identity of an existing bounty or grants authority to a wallet.
export function onyxRelease() {
  const release = process.env.NEXT_PUBLIC_RUBRIC_ONYX_RELEASE;
  return release === "v25" || release === "paused" ? release : "v24";
}

export function isV25Realm(net: CircuitNetwork) {
  return net.chainId === "onyx-1" && net.realm === onyxV25Realm;
}

export function isRetiredRealm(net: CircuitNetwork) {
  return onyxRelease() !== "v24" && net.chainId === "onyx-1" &&
    (net.realm === onyxV24Realm || net.realm === onyxLegacyRealm);
}

export function v25FundingError(config: RealmConfig): string | undefined {
  if (onyxRelease() !== "v25" || config.paused)
    return "New Onyx V25 bounties are paused. Existing work and proofs remain available.";
  if (config.admin !== onyxAdmin || config.verifier !== onyxOperator || config.feeRecipient !== onyxAdmin)
    return "V25 operator or fee settings have not been confirmed. Funding is unavailable.";
  if (config.panelCommitSeconds !== 300 || config.maxBounty !== 100_000 || config.feeBps !== 200)
    return "V25 voting or escrow terms have changed. Funding is unavailable.";
}
