#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 4 ]]; then
  echo "Usage: $0 <dev|onyx-1> <rpc-url> <gnokey-name> <g1-wallet-address>" >&2
  exit 2
fi
chain=$1
remote=$2
key=$3
address=$4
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
  *) echo "Deployment is limited to dev and Onyx." >&2; exit 2 ;;
esac

network=$(curl --fail --silent --show-error --max-time 12 "${remote%/}/status" |
  node -e 'const s=JSON.parse(require("node:fs").readFileSync(0)); if(s.result.sync_info.catching_up) process.exit(1); console.log(s.result.node_info.network)')
[[ $network == "$chain" ]] || { echo "Wrong chain at RPC." >&2; exit 2; }

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
pkg="gno.land/r/$address/proofcircuit"
stage=$(mktemp -d)
trap 'rm -f "$stage/proofcircuit.gno" "$stage/gnomod.toml"; rmdir "$stage"' EXIT
sed "s|gno.land/r/demo/proofcircuit|$pkg|" "$root/realm/gnomod.toml" > "$stage/gnomod.toml"
sed "s|g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5|$address|" "$root/realm/proofcircuit.gno" > "$stage/proofcircuit.gno"
(cd "$stage" && gno lint .)
gnokey maketx addpkg -pkgdir "$stage" -pkgpath "$pkg" -gas-fee 200000ugnot -gas-wanted 20000000 \
  -max-deposit 10000000ugnot -chainid "$chain" -remote "$remote" "$key"
