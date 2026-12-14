# Deployment and recovery

The production Vercel project tracks `main` with project root `web`, the Next.js preset and Node 26.x. Local development requires Node 22.19 or later. The Vercel build uses a hash-pinned Linux gnokey artifact. The Windows workspace runs Gno tooling under WSL. The application and worker use the existing Neon Free database.

## Configuration

Use [web/.env.example](web/.env.example) as the reference. Set `RUBRIC_CHAIN_ID` to `onyx-1`. The app accepts its official RPC and the configured Cumulo mirror. Set `RUBRIC_REALM` and `RUBRIC_FIRST_BLOCK` to the existing package and its source upload block. Set `RUBRIC_ORIGIN` to the production host for Adena signing. Link Neon Production to supply `DATABASE_URL` and configure the Gemini, dedicated Onyx verifier, operator and cron secrets in Vercel. The admin key stays out of Vercel.

Vercel Hobby allows a daily cron. The immediate submission trigger uses the durable queue, and authenticated hourly GitHub recovery provides additional processing within GitHub Actions quota. A GitHub schedule is best effort and may be delayed. Each invocation has a bounded runtime, and workers skip inactive realms. `npm run monitor -- --watch` can run on a trusted operator machine if faster recovery is needed. Use an authenticated invocation to retry dead-letter items only after resolving the cause.

The hourly recovery can make a second index call when more than 120 blocks remain after a pass. Each Onyx pass has a default ceiling of 1,800 blocks and a 42-second scan budget. Actual progress depends on RPC latency and the density of transactions. Check the observed lag in Telemetry after activation.

## Onyx approval

An authorized package approver enabled the Onyx realm uploaded in block 1,801,428. The current production Vercel project uses this realm with a dedicated testnet verifier. The [deployment receipt](https://gno.rpc.testnet.cumulo.me/tx?hash=0x8746ED4139B7348681F0C3D37069A46CEEE0A50168E78CFECE5A88BB2BFF41D1) and [public payout proof](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) identify the active package. Verify the admin, verifier and fee recipient in the realm configuration before testing a newer package.

To prepare the separate v2 path, set the local keyring path if needed and run:

```bash
export RUBRIC_ONYX_VERSION=v2
rpc=https://rpc.onyx.testnets.gno.land
deployer=g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda
bash scripts/deploy-realm.sh onyx-1 "$rpc" circuit-deploy "$deployer" --check
bash scripts/deploy-realm.sh onyx-1 "$rpc" circuit-deploy "$deployer" --simulate
```

After successful simulation with the owner's Onyx key, use `--broadcast` for that exact candidate path. Check GPAS and query the new package before running separate-role testnet exercises. Use its own app configuration if a browser is needed. Production continues to serve the existing Onyx realm path.

## Mainnet deployment checklist

Deploy the current checked-in realm candidate with the same wallet that uploaded Rubric on Onyx. The candidate includes escrow accounting and independent-review fixes added after the Onyx upload. Use Gno v1.8.1, Node 22.19 or newer, and the official mainnet RPC. The resulting package path is permanent on mainnet. [Official deployment guide](https://docs.gno.land/builders/getting-started/#4-deploy-your-package)

Run the read-only preflight from the repository root. It lints a temporary package with the mainnet namespace and bootstrap admin, verifies the network, and reads package availability, the wallet balance and the gas price. It can run before the grant arrives.

```bash
rpc=https://rpc.gno.land
deployer=g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda
realm=gno.land/r/$deployer/proofcircuit
key=circuit-deploy

bash scripts/deploy-realm.sh gnoland-1 "$rpc" "$key" "$deployer" --check
```

Once the grant is credited, use the local keyring that contains the deployer key. Leave `RUBRIC_DEPLOY_KEY_HOME` unset if the key is in the default gnokey keyring. Run the simulation and review the estimate. The final V2 candidate used 51,886,085 gas units on a local validator. The script requests 60 million gas units and its default budget reserves up to 10 GNOT for storage plus 0.06 GNOT for gas. For a smaller grant, set `RUBRIC_MAINNET_MAX_DEPOSIT_UGNOT` to an affordable cap and verify it by simulation. If the network gas floor rises, set `RUBRIC_MAINNET_GAS_FEE_UGNOT` to the reviewed fee, up to 0.2 GNOT.

```bash
export RUBRIC_DEPLOY_KEY_HOME="$HOME/rubric-proof-keys"
bash scripts/deploy-realm.sh gnoland-1 "$rpc" "$key" "$deployer" --simulate
```

After the simulation succeeds and the fee and durable deposit are approved by the operator, run the explicit broadcast command. Keep the deployer key and its password in the local keyring.

```bash
bash scripts/deploy-realm.sh gnoland-1 "$rpc" "$key" "$deployer" --broadcast
```

Save the transaction hash and confirmed upload block. Then check the exact package on the [mainnet approval status page](https://gpas.gno.land/) and query the live realm configuration when approval completes.

```bash
gnokey query -remote "$rpc" -data "$realm" vm/qpkgmeta_json
gnokey query -remote "$rpc" -data "$realm:config" vm/qrender
```

Verify the admin and initial operator addresses, and open `https://gno.land/r/$deployer/proofcircuit` in Gnoweb. Add the verified Gnoweb URL and package path to DoraHacks. The hosted Rubric app currently serves Onyx. To inspect an approved mainnet realm from a separate instance, configure `RUBRIC_CHAIN_ID=gnoland-1`, `RUBRIC_RPC=https://rpc.gno.land`, the exact realm and first block. Mainnet inspection is read-only. A production mainnet verifier and application write rollout require separate authorization.

## Backups and rollback

Export a proof bundle before clearing local state. Use an encrypted, non-public `pg_dump --format=custom` backup from the direct Neon endpoint for operational recovery. Test restoration into a separate database before switching the production connection. Restore evidence may also be republished through the app after matching live commitments. The app never points at temporary storage on Vercel.

The local backup drill used a scratch PostgreSQL database and verified that all three test review records survived a custom-format dump and restore. Exported review messages contain wallet signatures for independent checking. The evidence recovery endpoint restores commitment-matched rubric, submission, hold and verdict evidence. Review history is restored by restoring the database.

If a web release breaks a flow, promote the last verified production deployment in Vercel. Existing additive tables can remain in place. Check the live health and package state after rollback. Never restore or redeploy a stateful realm as part of a web rollback.
