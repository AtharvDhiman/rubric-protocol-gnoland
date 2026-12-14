#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 4 || $# -gt 5 ]]; then
  echo "Usage: $0 <dev|onyx-1|gnoland-1> <rpc-url> <gnokey-name> <g1-wallet-address> [--check|--simulate|--broadcast]" >&2
  exit 2
fi
chain=$1
remote=$2
key=$3
address=$4
mode=${5:-}
gas_wanted=40000000
gas_fee=200000
max_deposit=10000000
if [[ ! $address =~ ^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$ ]]; then
  echo "Invalid Gno.land wallet address." >&2
  exit 2
fi
case "$chain" in
  dev) ;;
  onyx-1)
    if [[ $address == g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5 ]]; then
      echo "Use a dedicated Onyx deployment key." >&2
      exit 2
    fi
    ;;
  gnoland-1)
    case "$remote" in
      https://rpc.gno.land|https://rpc.gno.land/|https://rpc.gno.land:443|https://rpc.gno.land:443/) remote=https://rpc.gno.land ;;
      *) echo "Use the official Gno.land mainnet RPC at https://rpc.gno.land." >&2; exit 2 ;;
    esac
    if [[ $address == g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5 ]]; then
      echo "Use the funded deployment wallet. The development fixture cannot deploy to mainnet." >&2
      exit 2
    fi
    mode=${mode:---check}
    case "$mode" in
      --check|--simulate|--broadcast) ;;
      *) echo "Choose --check, --simulate, or --broadcast for mainnet." >&2; exit 2 ;;
    esac
    gas_fee=${RUBRIC_MAINNET_GAS_FEE_UGNOT:-40000}
    max_deposit=${RUBRIC_MAINNET_MAX_DEPOSIT_UGNOT:-10000000}
    if [[ ! $gas_fee =~ ^[1-9][0-9]{0,5}$ ]] || (( gas_fee > 200000 )); then
      echo "The mainnet gas fee must be between 1 and 200000 ugnot." >&2
      exit 2
    fi
    if [[ ! $max_deposit =~ ^[1-9][0-9]{0,7}$ ]] || (( max_deposit > 10000000 )); then
      echo "The mainnet storage deposit cap must be between 1 and 10000000 ugnot." >&2
      exit 2
    fi
    ;;
  *) echo "Unsupported Gno.land chain." >&2; exit 2 ;;
esac

if [[ $chain != gnoland-1 ]]; then
  [[ -z $mode ]] || { echo "The optional deployment mode is for mainnet." >&2; exit 2; }
  network=$(curl --fail --silent --show-error --max-time 12 "${remote%/}/status" |
    node -e 'const s=JSON.parse(require("node:fs").readFileSync(0)); if(s.result.sync_info.catching_up) process.exit(1); console.log(s.result.node_info.network)')
  [[ $network == "$chain" ]] || { echo "Wrong chain at RPC." >&2; exit 2; }
fi

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
pkg="gno.land/r/$address/proofcircuit"
stage=$(mktemp -d)
trap 'rm -f "$stage/proofcircuit.gno" "$stage/gnomod.toml"; rmdir "$stage"' EXIT
sed "s|gno.land/r/demo/proofcircuit|$pkg|" "$root/realm/gnomod.toml" > "$stage/gnomod.toml"
sed -e "s|g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5|$address|" -e "s|gno.land/r/demo/proofcircuit|$pkg|" \
  "$root/realm/proofcircuit.gno" > "$stage/proofcircuit.gno"
(cd "$stage" && gno lint .)

home=()
if [[ -n ${RUBRIC_DEPLOY_KEY_HOME:-} ]]; then
  home=(-home "$RUBRIC_DEPLOY_KEY_HOME")
fi
simulation=()
if [[ $chain == gnoland-1 ]]; then
  node "$root/scripts/mainnet-preflight.mjs" "$address" "$pkg" "$gas_wanted" "$gas_fee" "$max_deposit" "$mode"
  if [[ $mode == --check ]]; then
    exit 0
  fi
  key_address=$(gnokey list "${home[@]}" | awk -v name="$key" '
    $2 == name { for (i = 3; i < NF; i++) if ($i == "addr:") { print $(i + 1); exit } }
  ')
  [[ $key_address == "$address" ]] || { echo "The deployment key does not match the namespace wallet." >&2; exit 2; }
  if [[ $mode == --simulate ]]; then
    simulation=(-simulate only)
  else
    simulation=(-simulate test)
  fi
fi

gnokey maketx addpkg "${home[@]}" "${simulation[@]}" -pkgdir "$stage" -pkgpath "$pkg" \
  -gas-fee "${gas_fee}ugnot" -gas-wanted "$gas_wanted" -max-deposit "${max_deposit}ugnot" \
  -chainid "$chain" -remote "$remote" "$key"
