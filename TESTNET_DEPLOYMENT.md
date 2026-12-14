# Testnet deployment

> Historical snapshot. See [current validation](TEST_REPORT.md) and [deployment procedure](DEPLOYMENT.md) for the current measurements, flags and authorization gates. Public uploads now default to read-only checks and start paused.

## Verified deployment

The production deployment uses Onyx `onyx-1` and the existing [Proof Circuit realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit). [The public Adena payout certificate](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) records 0.100 GNOT funded, 0.098 GNOT paid to the worker and 0.002 GNOT in protocol fees. Its receipt reference remains associated with the original realm.

The candidate uses the isolated `/proofcircuit/v24` namespace and includes independent verifier quorum. A Gno v1.8.1 development validator accepted the equivalent versioned package at block 1905. The upload used 79,682,150 gas and 9,877,100 local test ugnot in storage fees. Local transaction hash in base64 is `oIeA43PDOIps3Ziyrkf0Kcu3XrK6IKnkgOhjYKpEf9w=`. Local receipts have no public testnet or mainnet balance effects.

The Onyx preflight found the candidate path available. The namespace wallet held 27.1043 Onyx test GNOT at the balance check. The encrypted deployment key requires an authorized local unlock before signed simulation or upload. Candidate activation and public Adena tests remain pending the signed upload and callable package. A funding transfer is unnecessary at the observed balance.

## Reproduce the public preflight and upload

Use Gno v1.8.1 and Node 22, with the authorized namespace wallet in a local keyring. The commands below use the official RPC for Onyx. [Gno.land networks](https://docs.gno.land/resources/gnoland-networks/)

```sh
export RUBRIC_ONYX_VERSION=v24
export RUBRIC_DEPLOY_KEY_HOME=/path/to/authorized/gno/keyring
address=g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda
bash scripts/deploy-realm.sh onyx-1 https://rpc.onyx.testnets.gno.land circuit-deploy "$address" --check
bash scripts/deploy-realm.sh onyx-1 https://rpc.onyx.testnets.gno.land circuit-deploy "$address" --simulate
# Run only after confirming the simulation and intended transaction.
bash scripts/deploy-realm.sh onyx-1 https://rpc.onyx.testnets.gno.land circuit-deploy "$address" --broadcast
```

Record the transaction hash and block after the RPC confirms the upload, then verify package metadata and `quorum-version`. Test the candidate on an isolated release before changing the public production realm. Register three independently controlled verifier wallets and one separate reviewer, fund one small bounty, publish the evidence and collect signed votes. Check escrow on challenge, on the terminal transaction and through the proof verifier.

## Application release and rollback

Vercel uses the configuration in [web/.env.example](web/.env.example). The Neon migration runs during database initialization under an advisory lock. The release adds an idempotent vote receipt index and keeps all existing row and proof formats. After smoke-testing the production alias, monitor `/api/circuit/health` and the existing payout’s verified proof. To roll back the application, promote the previously known-good Vercel deployment and recheck both endpoints. Keep `RUBRIC_CHAIN_ID`, `RUBRIC_RPC` and `RUBRIC_REALM` on the original scope until a candidate is ready.


## Candidate V24 Onyx Preflight & Local Validator Deployment

- **Legacy Realm Preserved**: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit` remains untouched and active on `onyx-1` (payout `c9290d29d5304349a18bd709e74a9262` verified HTTP 200).
- **Candidate Namespace Verified Available**: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v24` confirmed `status: "absent"` via `scripts/deploy-realm.sh onyx-1 https://rpc.onyx.testnets.gno.land circuit-deploy g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda --check`.
- **Deployer Balance Verified**: `27,104,300 ugnot` (`27.1043 test GNOT`) via Onyx RPC `bank/balances/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda`.
- **Measured Gno v1.8.1 Candidate Resource Cost**: `79,673,326` gas used (gas wanted `85,000,000`), `98,508 bytes` storage delta (`9,850,800 ugnot` storage fee + `200,000 ugnot` gas fee = **`10,050,800 ugnot` / `10.0508 test GNOT`**).
- **Owner Broadcast Command** (deferred pending owner keyring authorization):
  ```bash
  export GNOROOT=/home/ayush/gno-1.8.1
  export RUBRIC_DEPLOY_KEY_HOME=/home/ayush/rubric-proof-keys
  export RUBRIC_ONYX_VERSION=v24
  bash scripts/deploy-realm.sh onyx-1 https://rpc.onyx.testnets.gno.land circuit-deploy g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda
  ```
- **Production Vercel Release**: Deployed `https://rubric-protocol-gnoland-3e4gue5md.vercel.app` aliased cleanly to `https://rubric-protocol-gnoland.vercel.app` (`dpl_33ACg7kmn8oawieqFuH7fN3qLroT`, `READY`), preserving Neon database state and adding 9 backward-compatible tables under advisory lock (`pg_advisory_xact_lock`).
