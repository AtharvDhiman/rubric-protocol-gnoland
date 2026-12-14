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
gas_wanted=60000000
gas_fee=200000
max_deposit=10000000
if [[ ! $address =~ ^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$ ]]; then
  echo "Invalid Gno.land wallet address." >&2
  exit 2
fi
case "$chain" in
  dev)
    if [[ -n $dev_version ]]; then
      [[ $dev_version =~ ^v([2-9]|[1-9][0-9]{1,3})$ ]] || { echo "Use a version from v2 to v9999." >&2; exit 2; }
      [[ ${remote%/} =~ ^http://(127\.0\.0\.1|localhost):[1-9][0-9]{0,4}$ ]] ||
        { echo "Use a loopback RPC for a local versioned package." >&2; exit 2; }
      gas_wanted=85000000
    fi
    ;;
  onyx-1)
    if [[ $address == g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5 ]]; then
      echo "Use a dedicated Onyx deployment key." >&2
      exit 2
    fi
    if [[ -n $onyx_version ]]; then
      [[ $onyx_version =~ ^v([2-9]|[1-9][0-9]{1,3})$ ]] || { echo "Use a version from v2 to v9999." >&2; exit 2; }
      [[ ${remote%/} == https://rpc.onyx.testnets.gno.land ]] ||
        { echo "Use the official Onyx RPC for a versioned candidate." >&2; exit 2; }
      mode=${mode:---check}
      gas_wanted=85000000
      case "$mode" in
        --check|--simulate|--broadcast) ;;
        *) echo "Choose --check, --simulate, or --broadcast." >&2; exit 2 ;;
      esac
    fi
    ;;
  gnoland-1)
    gas_wanted=85000000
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
    gas_fee=${RUBRIC_MAINNET_GAS_FEE_UGNOT:-60000}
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
  [[ -z $mode || $chain == onyx-1 && -n $onyx_version ]] ||
    { echo "Explicit deployment modes apply to mainnet and versioned Onyx packages." >&2; exit 2; }
  network=$(curl --fail --silent --show-error --max-time 12 "${remote%/}/status" |
    node -e 'const s=JSON.parse(require("node:fs").readFileSync(0)); if(s.result.sync_info.catching_up) process.exit(1); console.log(s.result.node_info.network)')
  [[ $network == "$chain" ]] || { echo "Wrong chain at RPC." >&2; exit 2; }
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
fi
if [[ $chain == onyx-1 && -n $onyx_version ]]; then
  node -e '
    const pkg = process.argv[1], rpc = process.argv[2];
    async function check() {
      const query = new URL("/abci_query", rpc);
      query.searchParams.set("path", JSON.stringify("vm/qpkgmeta_json"));
      query.searchParams.set("data", "0x" + Buffer.from(pkg).toString("hex"));
      const response = await fetch(query, { redirect: "error", signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error("Unable to read Onyx package metadata.");
      const { result } = await response.json();
      const base = result?.response?.ResponseBase;
      if (!base?.Data || base.Error) throw new Error("Onyx package metadata is unavailable.");
      const meta = JSON.parse(Buffer.from(base.Data, "base64").toString());
      if (meta.path !== pkg || meta.status !== "absent") throw new Error("Candidate path is already in use or could not be verified.");
      console.log("Onyx candidate path available: " + pkg);
    }
    check().catch(error => { console.error(error.message); process.exitCode = 1; });
  ' "$pkg" "$remote"
  if [[ $mode == --check ]]; then
    exit 0
  fi
fi
if [[ $chain == gnoland-1 || $chain == onyx-1 && -n $onyx_version ]]; then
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
