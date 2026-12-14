# Judge quick start • Rubric Proof Circuit

**Start with the [Onyx payment certificate](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262).** Everything in the first three checks is read-only or simulated. No wallet, funds, account or AI key is needed.

## 1. Follow a real testnet payment • 60 seconds

1. Confirm the certificate shows `onyx-1`, bounty `c9290d29d5304349a18bd709e74a9262` and the [original Proof Circuit realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit).
2. Read the criterion asking how escrow and evidence make a bounty verifiable. Compare it with the worker’s answer and the verdict. The poster and worker are different wallets.
3. Choose **Verify proof**. A successful live comparison shows **Proof matches confirmed chain records** with the current reference block. This block can be newer than the settlement.
4. Scroll to the receipts and compare them with the [transaction table](TESTING.md#public-onyx-run). The historical **Seal**, **SubmitWork** and **RecordVerdict** transactions landed at blocks 1,845,272, 1,845,281 and 1,845,283. Of 0.100 test GNOT in escrow, the worker received 0.098 and the protocol received 0.002. The amounts sum to the original escrow.
5. Select **Download JSON**. Loading the file under [Verify a downloaded bundle](https://rubric-protocol-gnoland.vercel.app/proof#verify-bundle) checks its contents locally. If RPC reads fail, leave chain provenance unconfirmed until the live comparison succeeds.

## 2. Change the outcome • 45 seconds

Open [Guided Demo](https://rubric-protocol-gnoland.vercel.app/demo) in **Simulation Mode**. Keep the default 1 GNOT practice amount and choose **Approved work**. Select **Seal practice bounty**, **Submit and check**, **Accept approval**, **Settle practice bounty** and **Verify practice receipt**. Look for a simulated 0.98 worker payout, 0.02 fee and matching practice commitments.

Repeat with **Rejected work**. The submitted 17 laps fail the required 42. Accept rejection to see a full refund. Try **Uncertain evidence** to see why the reviewer must decide. These browser scenarios use local checks and never sign a transaction.

## 3. Inspect a disputed proposal • 30 seconds

In [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof#verify-bundle), select **Load a local quorum example**. Inspect the two verifier votes, proposal, challenge and independent ruling. The [saved bundle](web/public/examples/local-quorum-proof.json) comes from a local validator. It demonstrates the candidate workflow separately from the public Onyx escrow. **Load a local validator example** opens a [signed rejection](web/public/examples/local-review-proof.json).

## Reproduce the candidate on a local validator

From a clean checkout use Node.js 22.19 or newer and Bash. The two archive checks require only the web dependencies. The signed suites also need Gno v1.8.1 with `gno`, `gnokey` and `gnoland` on `PATH` and `GNOROOT` set to the matching source directory.

```sh
cd web
npm ci
npm run verify:proof -- public/examples/local-quorum-proof.json
npm run verify:proof -- public/examples/local-review-proof.json
npm run build
cd ..
bash scripts/test-quorum-stack.sh
```

The script creates a disposable `dev` validator, test wallets and SQLite database. It exercises escrow settlement, reviewer intervention, team and milestone flows, quorum challenges and conflicting votes. It does not require a live AI key. Offline checks establish consistency within the supplied bundle. The original validator's transaction history cannot be recovered merely by starting a new validator.

For an optional developer bounty, run `QUORUM_E2E_PUBLIC_GITHUB=1 bash scripts/test-quorum-stack.sh`. The suite checks [Gno PR 6601](https://github.com/gnolang/gno/pull/6601), pinned head `f6194a2c31fc7d9adcefe07e1f3d97ad803d8ddd`, an exact added line and commit membership. This case needs GitHub public API access. The Gno VM tests cover unchallenged finalization using controlled time.

[Three-minute presentation and test inputs](DEMO_SCRIPT.md) · [Developer Hub](https://rubric-protocol-gnoland.vercel.app/developers) · [Technical testing notes](TESTING.md)
