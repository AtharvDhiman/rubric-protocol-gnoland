#!/usr/bin/env bash
set -euo pipefail

ROOT="${RUBRIC_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
: "${GNOROOT:?Set GNOROOT to the Gno v1.8.1 source directory}"
GNO_BIN="${GNO_BIN:-gno}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

ln -s "$GNOROOT/gnovm" "$TMP/gnovm"
mkdir -p "$TMP/examples/gno.land/r/demo/proofcircuit" "$TMP/examples/gno.land/r/demo/circuitconsumer"
touch "$TMP/examples/gnowork.toml"
cp "$ROOT/realm/"*.gno "$ROOT/realm/gnomod.toml" "$TMP/examples/gno.land/r/demo/proofcircuit/"
cp "$ROOT/examples/native-consumer/"*.gno "$TMP/examples/gno.land/r/demo/circuitconsumer/"
cat > "$TMP/examples/gno.land/r/demo/circuitconsumer/gnomod.toml" <<'EOF'
module = "gno.land/r/demo/circuitconsumer"
gno = "0.9"
EOF

cd "$TMP/examples/gno.land/r/demo/circuitconsumer"
"$GNO_BIN" lint -root-dir "$TMP" .
"$GNO_BIN" test -root-dir "$TMP" -v .
