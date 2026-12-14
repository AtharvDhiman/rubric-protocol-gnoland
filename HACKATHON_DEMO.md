# Proof Circuit technical walkthrough

Judges can follow the public [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof), inspect the [existing verified Onyx payment](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) and reproduce the candidate workflows on a local validator. A wallet and funding are unnecessary for these public reads and offline checks.

| Scenario | Reproduce | Expected chain evidence |
| --- | --- | --- |
| A · Developer bounty | Run the local suite with `QUORUM_E2E_PUBLIC_GITHUB=1`. It seals criteria for [Gno PR 6601](https://github.com/gnolang/gno/pull/6601), pins head `f6194a2c31fc7d9adcefe07e1f3d97ad803d8ddd`, checks an exact added line and confirms commit membership. | The test signs two matching votes and verifies the proposal keeps escrow locked. Gno's time-controlled contract test then covers unchallenged finalization and its exact payout. The public Onyx certificate separately demonstrates a real testnet payment. |
| B · Failed work | The legacy signed suite records an independent rejection and verifies the full refund. Import [the signed local rejection example](web/public/examples/local-review-proof.json) or run the suite again with fresh wallets. The quorum run also uses contradictory votes to trigger review. | Rejection refunds the poster. A conflicted initial quorum remains on hold with funds conserved until review or eligible expiry. |
| C · Challenged verdict | Choose **Load a local quorum example** in the Proof Explorer or import [the saved quorum bundle](web/public/examples/local-quorum-proof.json). The legacy case also lets a worker challenge rejection and verifies the reviewer’s reversal. | Successful transactions record both votes, the proposal, challenge and independent ruling. The worker received 0.098 local test GNOT from a 0.100 GNOT bounty. |

```sh
cd web
npm ci
npm run build
npm run verify:proof -- public/examples/local-quorum-proof.json
cd ..
QUORUM_E2E_PUBLIC_GITHUB=1 bash scripts/test-quorum-stack.sh
```

Put Gno v1.8.1 on `PATH` and set `GNOROOT` to its source tree for the signed suite. The GitHub case uses bounded public metadata reads and depends on GitHub availability. The default suite can run without GitHub or an AI key. A supplied proof can establish offline consistency. Verify against a matching RPC and confirmed receipts to establish chain provenance.
