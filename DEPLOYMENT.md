# Deployment and recovery

The [hosted app](https://rubric-protocol-gnoland.vercel.app/) serves the original Onyx realm. Public deployments are immutable. Keep its RPC, evidence database scope, first block and proof URLs available. Run the commands below in Bash from the checkout root. Each code block has a separate gate. No public simulation, upload or role change was performed during this review.

## Configuration

Use Node 22.19 or newer, npm with [the committed lockfile](web/package-lock.json), Bash, curl, awk, GNU sed and Gno v1.8.1. See [tool hashes and installation](.github/workflows/verify.yml), [network list](https://docs.gno.land/resources/gnoland-networks/) and [gnokey commands](https://docs.gno.land/users/interact-with-gnokey/). The first two exports use the existing WSL installation. On another machine point them at the matching sources and binaries.

```bash
export GNOROOT="$HOME/gno-1.8.1"
export PATH="$HOME/rubric-circuit-tools:$HOME/node-v22.19.0-linux-x64/bin:$PATH"
gnokey version
node --version
(cd web && npm ci && npm run lint && npm run typecheck && npm run test:coverage && npm run build)
node --test scripts/mainnet-preflight.test.mjs
(cd realm && gno lint . && gno test -v .)
bash scripts/test-native-consumer.sh
bash scripts/test-quorum-stack.sh
```

The last command creates a temporary local dev chain, disposable accounts and an isolated SQLite database, simulates and signs a versioned upload, tests the paused bootstrap, roles and settlement workflows, then removes the validator data. Keep public secrets out of that shell. Check [the release checklist](docs/FINAL_RELEASE_CHECKLIST.md) before handling a public key.

## Mainnet deployment checklist

### 1. Check the existing encrypted key and balance

Use the same public address as the Onyx namespace. Keep a verified backup of the encrypted keyring offline. Enter any required unlock phrase directly at the local gnokey prompt. Keep deployer credentials out of Vercel, terminals with transcripts, Git and chat. Close other processes holding the keyring.

```bash
export RUBRIC_DEPLOY_KEY_HOME="$HOME/rubric-proof-keys"
deployer=g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda
key=circuit-deploy
chain=gnoland-1
rpc=https://rpc.gno.land
realm="gno.land/r/$deployer/proofcircuit"
upload=(bash scripts/deploy-realm.sh "$chain" "$rpc" "$key" "$deployer")
"${upload[@]}" --check
```

This is read-only. It lints the exact staged package, matches the local public key to the namespace, checks the synced chain, queries `vm/qpkgmeta_json`, `bank/balances` and `auth/gasprice`. Both public networks default to this mode. Exit 2 means a gate blocked deployment. A tool, transport or unexpected RPC response can produce exit 1. Stop on any nonzero exit.

The default upload reserves 85,000,000 gas, a 100,000 ugnot fee and up to 10,000,000 ugnot of storage. That is a **10.1 GNOT upload budget** before separate role calls, operation and verification. An isolated v24 upload measured 9,879,000 ugnot of storage. Prices, addresses, package length and network limits may change the estimate. The live floor at one check was 85,000 ugnot. The script bounds `RUBRIC_MAINNET_GAS_FEE_UGNOT` to 200,000 and `RUBRIC_MAINNET_MAX_DEPOSIT_UGNOT` to 10,000,000. Never reduce a cap below the simulated requirement. Maintain a separate reserve for activation calls. Stop if sponsored funds cannot cover the total.

### 2. Simulate and authorize the upload

After funding, repeat step 1. With an authorized owner present, simulate locally signed delivery on the exact target.

```bash
"${upload[@]}" --simulate
```

`-simulate only` should show height zero and no broadcast hash. Confirm the exact namespace, source revision, account, gas and storage. Re-run checks if any change. Only after explicit mainnet spending authorization, use the following single broadcast. It simulates again with `-simulate test`.

```bash
"${upload[@]}" --broadcast
```

Retain the real output securely, including block, hash, storage and fee. Never repeat a timed-out upload blindly. If an RPC returns a base64 transaction hash, convert it to 32-byte hex before querying `/tx?hash=0x…`. Verify the response has no transaction error and the package metadata matches.

### 3. Confirm activation and the initial pause

```bash
gnokey query -remote "$rpc" -data "$realm" vm/qpkgmeta_json
gnokey query -remote "$rpc" -data "$realm:config" vm/qrender
gnokey query -remote "$rpc" -data "$realm:stats" vm/qrender
export RUBRIC_CHAIN_ID="$chain" RUBRIC_RPC="$rpc" RUBRIC_REALM="$realm"
unset RUBRIC_EXPLORER
verify_realm() { (cd web && npx tsx scripts/verify-realm.mts "$@"); }
verify_realm bootstrap "$deployer"
```

Wait for a live, callable package. An inert package has no usable escrow. Check [mainnet status](https://gpas.gno.land/) or [Onyx status](https://gpas.onyx.testnets.gno.land/) on the correct network. Stop if rejected. The bootstrap check verifies the admin, initial verifier and fee recipient, pause, zero activity, 2% fee, seven-day grace and workflow and quorum interface versions. The deployment script sets `bootstrapPaused` to true for public uploads. The checked-in development fixture starts open.

### 4. Initialize separate roles while paused

Prepare the verifier, fee recipient and reviewer addresses out of band. Confirm custody and role separation. The verifier must be able to pay its own call fees. An audited operating process is required for any mainnet verification. This build disables mainnet server and wallet signing. These examples use the native client. Every broadcast requires its own explicit authorization.

```bash
read -r -p "Verifier public address " verifier
read -r -p "Fee recipient public address " fee
read -r -p "Reviewer public address " reviewer
admin_call() {
  local mode="$1" method="$2" value
  shift 2
  case "$mode" in only|test) ;; *) return 2 ;; esac
  case "$method" in SetOperators|SetReviewer|SetQuorumVerifier|SetLimits) ;; *) return 2 ;; esac
  local -a args=()
  for value in "$@"; do args+=(-args "$value"); done
  gnokey maketx call -home "$RUBRIC_DEPLOY_KEY_HOME" -chainid "$chain" -remote "$rpc" \
    -pkgpath "$realm" -func "$method" "${args[@]}" -gas-wanted 20000000 \
    -gas-fee 25000ugnot -max-deposit 5000000ugnot -simulate "$mode" "$key"
}
admin_call only SetOperators "$verifier" "$fee"
```

Review the simulation and live gas floor for each action. `test` means **broadcast after simulation**. Verify each receipt before the next command.

```bash
admin_call test SetOperators "$verifier" "$fee"
admin_call only SetReviewer "$reviewer" true
admin_call test SetReviewer "$reviewer" true
verify_realm configured "$deployer" "$verifier" "$fee" "$reviewer"
```

For quorum, enable three independently controlled addresses separately with `admin_call only SetQuorumVerifier "$member" true`, then the authorized `admin_call test SetQuorumVerifier "$member" true` for each. Append the three public addresses to both `configured` and `open` checks. The registry must be active. A signed web profile alone grants no contract role. The signed validator exercise tests all three registrations.

### 5. Open only after operational review

Confirm a functioning independent verifier, reviewer access, public evidence recovery, adequate balances and the reviewed maximum per task. The sample limit is 0.1 GNOT. Keep the realm paused while any gate remains unmet.

```bash
admin_call only SetLimits 100000 false
admin_call test SetLimits 100000 false
verify_realm open "$deployer" "$verifier" "$fee" "$reviewer"
gnokey query -remote "$rpc" -data "$realm:config" vm/qrender
```

Verify `maxBounty=100000` separately. Record deployment and role receipts, deployed revision and Gnoweb URL. Confirm the interface and public content through Gnoweb. A successful web build cannot establish package activation.

## Onyx approval

For a separately authorized testnet candidate, set the key variables from step 1 and replace the network, namespace and command array together.

```bash
export RUBRIC_ONYX_VERSION=v25
chain=onyx-1
rpc=https://rpc.onyx.testnets.gno.land
realm="gno.land/r/$deployer/proofcircuit/$RUBRIC_ONYX_VERSION"
upload=(bash scripts/deploy-realm.sh "$chain" "$rpc" "$key" "$deployer")
"${upload[@]}" --check
```

The [V25 upload at block 1,871,960](https://rpc.onyx.testnets.gno.land/tx?hash=0x1406730ca4d5a4a284549d27782d08645851f6cae213c48b91e0b6b4aa0e1cab) is live. See the [subsequent admin receipts](README.md#verified-onyx-testnet-transactions). The current Onyx deployment accepts standard V25 bounties with a 100,000 ugnot cap. Its 300-second panel commitment interval applies to disputes opened there. Existing V24 panels keep their original deadlines. A paused V24 realm still supports submissions, reviews, refunds and settlement.

### Onyx website settings

Keep `RUBRIC_REALM=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit` and `RUBRIC_CHAIN_ID=onyx-1` for the hosted app. Changing the primary path would repoint historical reads. V24 and V25 use explicit routes, separate sign-ins and their own receipt checkpoints.

Set `NEXT_PUBLIC_RUBRIC_ONYX_RELEASE=v25` and `RUBRIC_MONITOR_V25=both` for production. Rebuild the browser and server together. In an incident use `paused` to close new funding through the app while leaving recovery available. An on-chain pause separately requires an admin call to `SetLimits`. Omitting the release flag selects the older V24 interface for compatibility. Never fall back to that interface to service a V25 escrow.

For a read-only check from `web/`, set the shell's `RUBRIC_REALM` to the full path **including** `/v25` for the CLI process only. With the Onyx RPC and chain ID set, run `npx tsx scripts/verify-realm.mts v25-open` or use `v25-paused` for a paused deployment. These two checks validate the approved standard bounty configuration, with the deployer as the testnet fee recipient. They make no claims about panel or quorum registrations. Confirm reviewer eligibility on the correct realm before a vote. Do not reuse QA grants for a public panel.

Run `node scripts/test-realm-cutover.mjs` with `RUBRIC_BROWSER_URL` set to the deployment origin and the matching release flag. It checks funding, the original proofs, V24 recovery and the V25 explorer without a wallet signature.

## Frontend and production deployment

Use [the server environment template](web/.env.example). Hosting requires the exact HTTPS `RUBRIC_ORIGIN`, explicit network, trusted RPC, matching explorer and realm, first upload block and durable `DATABASE_URL` or `POSTGRES_URL`. A new SQLite file initializes automatically outside Vercel. PostgreSQL runs additive migrations on first connection under a transaction lock. Back up before deployment. A production build checks environment shape and blocks public secret variables. Only an Onyx instance may use a dedicated testnet verifier. Keep all admin keys out of hosting.

For mainnet observation use a **separate read-only instance**, `gnoland-1`, `https://rpc.gno.land`, `https://gno.land` and the verified package path. Preserve the existing Onyx project configuration and links. For an authorized web release review the Git diff and deployment target, push the reviewed code to the existing Git-linked Vercel project's production branch `main` with root `web` and build command `npm run build`. Verify the deployed commit ID matches the reviewed revision. This review did not push, change production variables or deploy.

```bash
curl -fsS --max-time 20 https://rubric-protocol-gnoland.vercel.app/api/circuit/health
(cd web && npx tsx scripts/test-hosted-release.mts --read-only)
```

The hosted check targets the original Onyx application. Confirm the desired chain and realm at `/api/circuit/health` and look for connected database, active realm and callable status. Reopen the existing proof. For an authorized test transaction use separate creator and worker accounts, a deterministic criterion such as `Contains exact text: READY FOR RELEASE`, then publish matching work. Confirm funding, submission and settlement separately. For 100,000 ugnot expect 98,000 net and 2,000 protocol fee, excluding transaction fees. Save the proof, compare RPC receipts, signer addresses, balances, chain ID and evidence commitments, then verify the exported bundle offline. A proposal alone is pending. Real mainnet movements require separate approval.

## Backups and rollback

Back up a direct Postgres connection with `pg_dump --format=custom` to encrypted non-public storage. Restore to a new isolated database and verify prior proofs and note signatures before switching. Keep the original escrow and historical scopes. On a faulty release roll back the web deployment to the last verified revision. Preserve additive columns and never delete a realm as a web rollback.

For unexpected behavior stop workers and use the authorized administrator to simulate and then broadcast `SetLimits` with the current cap and `true`. Verify the pause. This prevents new escrow, while existing decisions and reclaim rights remain live. Preserve hashes and investigate before any retry. A missing key, wrong signer, stale RPC, failed simulation or insufficient balance is a stop condition. Re-read the latest chain state before retrying. A path already occupied requires inspection, never a blind overwrite.
