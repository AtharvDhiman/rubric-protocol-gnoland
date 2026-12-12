# Rubric / Proof Circuit

Rubric seals the acceptance criteria for a bounty and locks its GNOT in a Gno.land realm. A worker commits the submission. The verifier returns a ruling for every clause. Approval pays the worker after a 2% fee. Rejection returns the full bounty to the poster. Open tasks can be reclaimed after the deadline. Submitted or held tasks have seven more days for a ruling.

The app displays the rubric, work, review reason and verdict only after their canonical hashes match the realm. Low-confidence or inconsistent output goes to independent review. Provider outages leave escrow awaiting a decision, with a retry delay. An authorized reviewer can sign a hold and rule on every clause using Adena.

## Run the web app

Requires Node.js 22.19 or later and a writable disk for SQLite. The verifier also needs the Gno v1.8.1 CLI and a funded testnet key in an encrypted `gnokey` key store. The app and database can run on the same machine.

```sh
cd web
npm ci
cp .env.example .env.local
npm run dev
```

Visit `http://localhost:3000`. Configure Adena for the same chain ID and RPC as the app, and get free test GNOT from the faucet. The circuit displays an unavailable state until it can read a realm. [Adena](https://adena.app/) · [Gno.land faucet](https://faucet.gno.land/) · [Gno network documentation](https://docs.gno.land/resources/gnoland-networks/)

For the automatic verifier, configure a Gemini free-tier key, a funded verifier key, and a random operator token. Set the realm's verifier address using the admin's `SetOperators` action and optionally authorize independent reviewers with `SetReviewer`. Keep the admin separate from the runtime verifier. Run `npm run monitor -- --watch` beside the web process to pick up confirmed submissions and retry recoverable failures. The monitor uses the same operator token as the web process. The server signs only against the verifier address reported by the configured realm. Gemini receives the public text of the rubric and submission. It evaluates that text and cannot inspect external files or sites.

On Windows with WSL, set `RUBRIC_GNOKEY_WSL=1` and set `RUBRIC_GNOKEY_BIN` and `RUBRIC_GNOKEY_HOME` to their Linux paths. Back up the evidence database with SQLite's backup mechanism. The chain holds digests and escrow state. Evidence text is stored by the web instance.

## Drive and inspect the circuit

Use **Drive the circuit** to follow the car by scrolling or selecting a sector. Auto Drive stops on manual scrolling. Reduced motion snaps to each sector. The guided demo at `/demo` simulates funding, checking text, manual review, payout and refund locally.

New rubrics include the category in a version 2 commitment. Older tasks retain their version 1 digest and appear under Uncategorized. My Work filters the full grid before pagination and includes signed activity from the receipt index. Telemetry reports realm totals, signer configuration, gas reserves and daily request usage. The monitor screen shows queue entries, retry timing, the last heartbeat and block coverage.

The monitor reads successful realm events from blocks and hashes the transaction bytes. On a fresh database it starts at block 1 for dev or the latest 21 blocks on other networks. Set `RUBRIC_FIRST_BLOCK` to the realm deployment height before starting it for full history. Transaction details link to the configured node. The wallet preflight budgets 12 million gas at the current chain rate with a 0.02 GNOT reserve floor and a 5 GNOT storage cap. Adena displays the final fees.

The first hold is a realm transaction. While held, authorized independent reviewers can sign additional public notes using [Adena SignArbitrary](https://docs.adena.app/integrations/transactions/sign-arbitrary-data). Pin `RUBRIC_ORIGIN` to the exact public origin. Notes are verified and archived in SQLite with a unique nonce. They do not change the escrow deadline or move funds.

## Onyx testnet

The realm upload was committed on `onyx-1` at block **1,801,428** with transaction hash `8746ED4139B7348681F0C3D37069A46CEEE0A50168E78CFECE5A88BB2BFF41D1`. The chain accepted the upload, while package enablement remains pending. The chain reports the package as `inert` and pending an authorized package approver. The realm will accept calls once enabled. The Onyx package-status service was degraded at the time of verification. [Onyx transaction via Cumulo RPC](https://gno.rpc.testnet.cumulo.me/tx?hash=0x8746ED4139B7348681F0C3D37069A46CEEE0A50168E78CFECE5A88BB2BFF41D1) · [Onyx package status](https://gpas.onyx.testnets.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit)

```dotenv
RUBRIC_CHAIN_ID=onyx-1
RUBRIC_FIRST_BLOCK=1801428
RUBRIC_RPC=https://gno.rpc.testnet.cumulo.me
RUBRIC_REALM=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
RUBRIC_EXPLORER=https://onyx.testnets.gno.land
```

To reproduce the deployment under another namespace, install `gno` and `gnokey`, fund a dedicated Onyx key and use `bash scripts/deploy-realm.sh onyx-1 <rpc> <key-name> <wallet-address>`. To use a local validator, use chain ID `dev` and its local RPC. The script inserts the wallet address in the realm path and bootstrap admin. The address in the source realm is Gno's known development fixture.

## Verification

```sh
cd web
npm run lint
npm run typecheck
npm test
npm run build
```

For provider tests, export `RUN_JUDGE_TESTS=1` and a free-tier Gemini key, then run `npm run test:live`. For escrow integration, deploy the realm to a funded local Gno validator, configure the app with the local admin fixture key, and run `npm run test:e2e` with the same key settings and operator token. The integration script refuses public networks.

Proof Circuit was adapted from the supplied HTML sketch and the pacing of the Superteam winter challenge reference. Racing photography was generated for this project. Protocol source was adapted from the original Rubric repository. [Source lineage](https://github.com/AtharvDhiman/rubric-protocol-coingecko/tree/2c1116e) · [Winter Challenge](https://vn.superteam.fun/winter-challenge/)
