#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/rubric-stack.XXXXXXXX")
: "${GNOROOT:?Set GNOROOT to the Gno source directory}"
rpc_port=${RUBRIC_TEST_RPC_PORT:-26669}
peer_port=${RUBRIC_TEST_PEER_PORT:-26668}
web_port=${RUBRIC_TEST_WEB_PORT:-3118}
validator=
server=
cleanup() {
  local code=$?
  if (( code != 0 )); then
    head -n 14 "$work/validator.log" 2>/dev/null || true
    tail -n 35 "$work/validator.log" "$work/web.log" 2>/dev/null || true
  fi
  if [[ -n $server ]]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  if [[ -n $validator ]]; then kill "$validator" 2>/dev/null || true; wait "$validator" 2>/dev/null || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT

export RUBRIC_CHAIN_ID=dev
export RUBRIC_RPC="http://127.0.0.1:$rpc_port"
export RUBRIC_EXPLORER="$RUBRIC_RPC"
export RUBRIC_DEV_VERSION=v24
if [[ ${RUBRIC_TEST_TIMED_PANEL:-0} == 1 ]]; then export RUBRIC_DEV_VERSION=v25; fi
export RUBRIC_DEV_BOOTSTRAP_PAUSED=1
export RUBRIC_DB_PATH="$work/data.sqlite"
export RUBRIC_VERIFIER_KEY=quorum-ci
export RUBRIC_GNOKEY_BIN=gnokey
export RUBRIC_GNOKEY_HOME="$work/keyring"
export RUBRIC_DEPLOY_KEY_HOME="$RUBRIC_GNOKEY_HOME"
export RUBRIC_GNOKEY_PASSWORD
RUBRIC_GNOKEY_PASSWORD=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
export RUBRIC_DEV_KEY_PASSWORD="$RUBRIC_GNOKEY_PASSWORD"
export QUORUM_E2E_ORIGIN="http://127.0.0.1:$web_port"
export WORKFLOW_E2E_ORIGIN="$QUORUM_E2E_ORIGIN"
export RUBRIC_OPERATOR_TOKEN
RUBRIC_OPERATOR_TOKEN=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
unset DATABASE_URL POSTGRES_URL RUBRIC_GNOKEY_WSL

printf '%s\n%s\n' "$RUBRIC_GNOKEY_PASSWORD" "$RUBRIC_GNOKEY_PASSWORD" |
  gnokey add -quiet -home "$RUBRIC_GNOKEY_HOME" -insecure-password-stdin -nobackup "$RUBRIC_VERIFIER_KEY" >/dev/null
admin=$(gnokey list -home "$RUBRIC_GNOKEY_HOME" | awk '{ for (i = 1; i < NF; i++) if ($i == "addr:") { print $(i+1); exit } }')
[[ $admin =~ ^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$ ]]
export RUBRIC_REALM="gno.land/r/$admin/proofcircuit/$RUBRIC_DEV_VERSION"
cat "$GNOROOT/gno.land/genesis/genesis_balances.txt" > "$work/balances.txt"
printf '\n%s=10000000000000ugnot\n' "$admin" >> "$work/balances.txt"
: > "$work/txs.jsonl"

config="$work/node/config/config.toml"
mkdir -p "$(dirname -- "$config")"
gnoland config init -config-path "$config" >/dev/null
gnoland config set rpc.laddr -config-path "$config" "tcp://127.0.0.1:$rpc_port" >/dev/null
gnoland config set p2p.laddr -config-path "$config" "tcp://127.0.0.1:$peer_port" >/dev/null
gnoland config set consensus.timeout_commit -config-path "$config" 500ms >/dev/null
gnoland start -lazy -chainid dev -gnoroot-dir "$GNOROOT" -data-dir "$work/node" -genesis "$work/genesis.json" \
  -genesis-balances-file "$work/balances.txt" -genesis-txs-file "$work/txs.jsonl" \
  -skip-genesis-sig-verification -log-level error > "$work/validator.log" 2>&1 &
validator=$!
for attempt in {1..60}; do
  if curl -fs --max-time 2 "$RUBRIC_RPC/status?heightGte=1" >/dev/null; then break; fi
  kill -0 "$validator"
  if (( attempt == 60 )); then echo "Local validator did not become ready." >&2; exit 1; fi
  sleep 1
done
upload=(bash "$root/scripts/deploy-realm.sh" dev "$RUBRIC_RPC" "$RUBRIC_VERIFIER_KEY" "$admin")
"${upload[@]}" --check
"${upload[@]}" --simulate
deployment=$("${upload[@]}" --broadcast)
printf '%s\n' "$deployment"
grep -qx 'OK!' <<< "$deployment"

(cd "$root/web" && node --import tsx scripts/verify-realm.mts bootstrap "$admin")
gnokey query -remote "$RUBRIC_RPC" -data "$RUBRIC_REALM:config" vm/qrender | grep -q '"paused":true'
printf '%s\n' "$RUBRIC_DEV_KEY_PASSWORD" | gnokey maketx call -home "$RUBRIC_GNOKEY_HOME" \
  -chainid dev -remote "$RUBRIC_RPC" -insecure-password-stdin -pkgpath "$RUBRIC_REALM" \
  -func SetLimits -args 50000000 -args false -gas-fee 25000ugnot -gas-wanted 20000000 \
  -max-deposit 5000000ugnot -simulate test "$RUBRIC_VERIFIER_KEY"
gnokey query -remote "$RUBRIC_RPC" -data "$RUBRIC_REALM:config" vm/qrender | grep -q '"paused":false'
cd "$root/web"
if [[ ${RUBRIC_TEST_TIMED_PANEL:-0} == 1 ]]; then
  node --import tsx scripts/e2e-panel.mts
  exit 0
fi
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port "$web_port" > "$work/web.log" 2>&1 &
server=$!
curl -fsS --retry 15 --retry-delay 1 --retry-connrefused --max-time 10 "$QUORUM_E2E_ORIGIN/api/circuit/health" >/dev/null
npx tsx scripts/e2e-quorum.ts
npx tsx scripts/e2e-workflows.ts
E2E_API="$QUORUM_E2E_ORIGIN/api/circuit" npx tsx scripts/e2e.ts
