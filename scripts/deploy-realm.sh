#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 4 || $# -gt 5 ]]; then
  echo "Usage: $0 <dev|onyx-1|gnoland-1> <rpc-url> <gnokey-name> <g1-wallet-address> [--check|--simulate|--broadcast]" >&2
  echo "Set RUBRIC_ONYX_VERSION=v2 or later to deploy an isolated Onyx candidate." >&2
  exit 2
fi
chain=$1
remote=$2
key=$3
address=$4
mode=${5:-}
onyx_version=${RUBRIC_ONYX_VERSION:-}
dev_version=${RUBRIC_DEV_VERSION:-}
gas_wanted=85000000
gas_fee=100000
max_deposit=10000000
remote=${remote%/}
fail() { echo "$1" >&2; exit 2; }
[[ $address =~ ^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$ ]] || fail "Invalid Gno.land wallet address."
[[ $key =~ ^[[:alnum:]][[:alnum:]_.-]{0,79}$ ]] || fail "Use a local gnokey name."
case "$chain" in
  dev)
    [[ $remote =~ ^http://(127\.0\.0\.1|localhost):[1-9][0-9]{0,4}$ ]] || fail "Use a loopback dev RPC."
    max_deposit=11000000
    [[ -z $dev_version || $dev_version =~ ^v([2-9]|[1-9][0-9]{1,3})$ ]] || fail "Invalid dev version."
    mode=${mode:---broadcast}
    ;;
  onyx-1)
    [[ $remote == https://rpc.onyx.testnets.gno.land ]] || fail "Use the official Onyx RPC."
    [[ -z $onyx_version || $onyx_version =~ ^v([2-9]|[1-9][0-9]{1,3})$ ]] || fail "Invalid Onyx version."
    # The V25 dev simulation charged 10,219,800 ugnot for storage.
    if [[ $onyx_version == v25 ]]; then max_deposit=10300000; fi
    ;;
  gnoland-1)
    [[ $remote == https://rpc.gno.land:443 ]] && remote=https://rpc.gno.land
    [[ $remote == https://rpc.gno.land ]] || fail "Use the official mainnet RPC."
    # The local paused build used 81.15M gas. Allow the recommended 5% margin.
    gas_wanted=86000000
    gas_fee=${RUBRIC_MAINNET_GAS_FEE_UGNOT:-100000}
    # Reserve for activation as well as upload. The V25 Onyx storage charge
    # alone was 10,219,800 ugnot. Never raise this ceiling automatically.
    mainnet_storage_ceiling=10500000
    max_deposit=${RUBRIC_MAINNET_MAX_DEPOSIT_UGNOT:-$mainnet_storage_ceiling}
    [[ $gas_fee =~ ^[1-9][0-9]{0,5}$ ]] && (( gas_fee <= 200000 )) || fail "Gas fee must be 1 to 200000 ugnot."
    [[ $max_deposit =~ ^[1-9][0-9]{0,7}$ ]] && (( max_deposit <= mainnet_storage_ceiling )) || fail "Storage cap must be 1 to $mainnet_storage_ceiling ugnot."
    ;;
  *) fail "Unsupported Gno.land chain." ;;
esac
mode=${mode:---check}
case "$mode" in
  --check|--simulate|--broadcast) ;;
  *) fail "Choose --check, --simulate, or --broadcast." ;;
esac
if [[ $chain != dev && $address == g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5 ]]; then
  fail "Use a dedicated deployment key on public networks."
fi

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
pkg="gno.land/r/$address/proofcircuit"
if [[ $chain == onyx-1 && -n $onyx_version ]]; then
  pkg="$pkg/$onyx_version"
fi
if [[ $chain == dev && -n $dev_version ]]; then
  pkg="$pkg/$dev_version"
fi
stage=$(mktemp -d)
trap 'rm -f "$stage/proofcircuit.gno" "$stage/gnomod.toml"; rmdir "$stage"' EXIT
sed "s|gno.land/r/demo/proofcircuit|$pkg|" "$root/realm/gnomod.toml" > "$stage/gnomod.toml"
bootstrap=false
if [[ $chain != dev || ${RUBRIC_DEV_BOOTSTRAP_PAUSED:-0} == 1 ]]; then bootstrap=true; fi
# A short test window must never ship to a real-value deployment.
panel_window='5 * 60'
if [[ $chain == gnoland-1 ]]; then panel_window='12 * 60 * 60'; fi
sed -e "s|^const bootstrapPaused = false$|const bootstrapPaused = $bootstrap|" \
  -e "s|^const panelCommitTime = .*$|const panelCommitTime = $panel_window|" \
  -e "s|g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5|$address|" -e "s|gno.land/r/demo/proofcircuit|$pkg|" \
  "$root/realm/proofcircuit.gno" > "$stage/proofcircuit.gno"
grep -Fxq "const bootstrapPaused = $bootstrap" "$stage/proofcircuit.gno" || fail "Check the pause flag."
grep -Fxq "const bootstrapAdmin = \"$address\"" "$stage/proofcircuit.gno" || fail "Check the admin address."
grep -Fxq "const packagePath = \"$pkg\"" "$stage/proofcircuit.gno" || fail "Check the realm path."
grep -Fxq "const panelCommitTime = $panel_window" "$stage/proofcircuit.gno" || fail "Check the panel voting window."
(cd "$stage" && gno lint .)

home=()
if [[ -n ${RUBRIC_DEPLOY_KEY_HOME:-} ]]; then
  home=(-home "$RUBRIC_DEPLOY_KEY_HOME")
fi
key_address=$(gnokey list "${home[@]}" | awk -v name="$key" '
  $2 == name { for (i = 3; i < NF; i++) if ($i == "addr:") { print $(i + 1) } }
')
[[ $key_address == "$address" ]] || fail "The deployment key does not match the namespace wallet."
if [[ $chain == dev ]]; then
  network=$(curl --fail --silent --show-error --max-time 12 "$remote/status" |
    node -e 'const s=JSON.parse(require("node:fs").readFileSync(0)); if(s.result.sync_info.catching_up) process.exit(1); console.log(s.result.node_info.network)')
  [[ $network == dev ]] || fail "Wrong chain at RPC."
else
  node "$root/scripts/mainnet-preflight.mjs" "$address" "$pkg" "$gas_wanted" "$gas_fee" "$max_deposit" "$mode" "$chain"
fi
if [[ $mode == --check ]]; then
  echo "Local key matches the target wallet. No signing or broadcast."
  exit 0
fi
simulation=(-simulate test)
if [[ $mode == --simulate ]]; then simulation=(-simulate only); fi

addpkg=(maketx addpkg "${home[@]}" "${simulation[@]}" -pkgdir "$stage" -pkgpath "$pkg"
  -gas-fee "${gas_fee}ugnot" -gas-wanted "$gas_wanted" -max-deposit "${max_deposit}ugnot"
  -chainid "$chain" -remote "$remote")
if [[ $chain == dev && -n ${RUBRIC_DEV_KEY_PASSWORD:-} ]]; then
  [[ ${remote%/} =~ ^http://(127\.0\.0\.1|localhost):[1-9][0-9]{0,4}$ ]] ||
    { echo "Automated signing requires a loopback dev RPC." >&2; exit 2; }
  printf '%s\n' "$RUBRIC_DEV_KEY_PASSWORD" | gnokey "${addpkg[@]}" -insecure-password-stdin "$key"
else
  gnokey "${addpkg[@]}" "$key"
fi
