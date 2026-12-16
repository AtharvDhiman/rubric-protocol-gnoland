import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { validateHostedEnvironment } from "../web/scripts/deployment-config.mjs";

const wallet = "g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda";
const realm = "gno.land/r/" + wallet + "/proofcircuit";
const env = { RUBRIC_CHAIN_ID: "gnoland-1", RUBRIC_REALM: realm, RUBRIC_RPC: "https://rpc.gno.land",
  RUBRIC_ORIGIN: "https://host.example", DATABASE_URL: "postgresql://db.example/rubric" };

test("hosted configuration binds origins, database and signer policy", () => {
  assert.doesNotThrow(() => validateHostedEnvironment(env));
  for (const invalid of [{ RUBRIC_CHAIN_ID: "dev" }, { RUBRIC_REALM: "" }, { RUBRIC_RPC: "https://rpc.onyx.testnets.gno.land" },
    { RUBRIC_ORIGIN: "https://user@host.example" }, { RUBRIC_EXPLORER: "https://wrong.example" }, { DATABASE_URL: "" },
    { RUBRIC_VERIFIER_KEY: "fixture" }, { NEXT_PUBLIC_GEMINI_API_KEY: "invalid" }])
    assert.throws(() => validateHostedEnvironment({ ...env, ...invalid }));
});

test("V25 keeps the historic Onyx scope and requires receipt and verifier monitoring", () => {
  const onyx = { ...env, RUBRIC_CHAIN_ID: "onyx-1", RUBRIC_RPC: "https://rpc.onyx.testnets.gno.land",
    NEXT_PUBLIC_RUBRIC_ONYX_RELEASE: "v25", RUBRIC_MONITOR_V25: "both" };
  assert.doesNotThrow(() => validateHostedEnvironment(onyx));
  assert.doesNotThrow(() => validateHostedEnvironment({ ...onyx, NEXT_PUBLIC_RUBRIC_ONYX_RELEASE: "paused", RUBRIC_MONITOR_V25: "index" }));
  for (const invalid of [{ RUBRIC_REALM: realm + "/v25" }, { RUBRIC_REALM: realm + "/v24" },
    { NEXT_PUBLIC_RUBRIC_ONYX_RELEASE: "typo" }, { RUBRIC_MONITOR_V25: "off" }, env])
    assert.throws(() => validateHostedEnvironment({ ...onyx, ...invalid }));
});

function check(options = {}) {
  const { path = realm, chain = "gnoland-1", fee = "100000", deposit = "10500000", mode = "--check" } = options;
  // Run the actual CLI against in-process fixtures. No external RPC or signing tool.
  const source = `
    const fixture = ${JSON.stringify(options)};
    globalThis.fetch = async (url, opts) => {
      if (opts.redirect !== "error" || opts.method) throw Error("unexpected transport");
      const endpoint = new URL(url);
      const q = JSON.parse(endpoint.searchParams.get("path"));
      const payload = q === "vm/qpkgmeta_json" ? {path: process.argv[3], status: fixture.occupied ? "live" : "absent"} :
        q === "auth/gasprice" ? {gas:"1000",price:"1ugnot"} :
        q === "params/vm:p:storage_price" ? fixture.storagePrice ?? "100ugnot" : fixture.coins ?? "10600000ugnot";
      const result = endpoint.pathname === "/status" ?
        { node_info:{network:fixture.network ?? process.argv[8]},sync_info:{catching_up:false,latest_block_height:"77"} } :
        { response: { ResponseBase: { Data:Buffer.from(JSON.stringify(payload)).toString("base64") } } };
      return Response.json({result});
    };
    await import("./scripts/mainnet-preflight.mjs");`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", source, "check", wallet, path,
    chain === "gnoland-1" ? "86000000" : "85000000", fee, deposit, mode, chain], { cwd: new URL("../", import.meta.url), encoding: "utf8" });
  return result.status;
}

test("read-only CLI returns a distinct exit code for insufficient funding, occupied path and gas floor", () => {
  assert.equal(check(), 0);
  assert.equal(check({ coins: "" }), 2);
  assert.equal(check({ fee: "60000" }), 2);
  assert.equal(check({ occupied: true, mode: "--broadcast" }), 2);
  assert.equal(check({ network: "onyx-1" }), 1);
  assert.equal(check({ path: realm + "/v24" }), 1);
  assert.equal(check({ path: realm + "/v24", chain: "onyx-1" }), 0);
  assert.equal(check({ path: realm + "/v24/more", chain: "onyx-1" }), 1);
});

test("mainnet checks both the full budget and the storage price before signing", () => {
  assert.equal(check({ coins: "10599999ugnot" }), 2);
  assert.equal(check({ coins: "10600000ugnot" }), 0);
  assert.equal(check({ coins: "12000000ugnot", deposit: "10000000" }), 2);
  assert.equal(check({ storagePrice: "103ugnot", mode: "--simulate" }), 2);
  assert.equal(check({ storagePrice: "103ugnot", mode: "--broadcast" }), 2);
  for (const storagePrice of ["", "0ugnot", "100atom", ["100ugnot"]]) {
    assert.equal(check({ storagePrice }), 1);
  }
  assert.equal(check({ chain: "onyx-1", deposit: "10000000", storagePrice: "" }), 0);
});

test("the mainnet wrapper forwards its bounded cap to preflight without signing", () => {
  // Exercise the real staging and argument handling using shell functions in
  // a child process. No RPC, real keyring or validator is needed.
  const script = `
    unset RUBRIC_MAINNET_GAS_FEE_UGNOT
    gno() { [[ $1 == lint ]]; }
    gnokey() {
      [[ $1 == list ]] || exit 99
      echo "0. budget-test addr: ${wallet}"
    }
    node() {
      [[ $4 == 86000000 && $5 == 100000 && $7 == --check && $8 == gnoland-1 ]] || exit 98
      echo "cap=$6"
    }
    export -f gno gnokey node
    bash scripts/deploy-realm.sh gnoland-1 https://rpc.gno.land budget-test ${wallet} --check
  `;
  const [cmd, ...args] = process.platform === "win32" ? ["wsl.exe", "--", "bash", "-s"] : ["bash", "-s"];
  const run = (cap) => spawnSync(cmd, args, {
    input: `export RUBRIC_MAINNET_MAX_DEPOSIT_UGNOT='${cap}'\n${script}`,
    cwd: new URL("../", import.meta.url), encoding: "utf8",
  });
  for (const cap of ["", "10400000"]) {
    const result = run(cap);
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.match(result.stdout, new RegExp(`cap=${cap || "10500000"}\\b`));
  }
  for (const cap of ["10500001", "0", "-1", "1e7"]) {
    const blocked = run(cap);
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /Storage cap/);
  }
});
