# Testing and reproduction

## Test suites

Run the web commands in `web` with Node 22.19 or newer.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run start -- --hostname 127.0.0.1 --port 3100
```

In a second terminal, install the Playwright browsers if required and run:

```sh
npx playwright install chromium firefox
RUBRIC_BROWSER_URL=http://127.0.0.1:3100 npm run test:browser
```

Run `gno lint -root-dir "$GNOROOT" .` and `gno test -root-dir "$GNOROOT" -v .` in `realm`, with GNOROOT set to Gno v1.8.1. The suite executes real candidate transitions through the Gno VM and test banker. It checks conservation, locked disputed funds, early payout prevention, reviewer conflicts, cancellation and proof rendering.

Opt in to provider tests with `RUN_JUDGE_TESTS=1` and the free Gemini key in the shell, then run `npm run test:live`. PostgreSQL-specific tests require a scratch PostgreSQL instance. The default run uses SQLite and skips environment-gated cases. The local validator integration command `npm run test:e2e` accepts only the private development chain. See the [test history](TEST_REPORT.md) for earlier runs.

## Public Onyx run

A creator and a separate worker used real Adena wallets on `onyx-1`. Vercel published the matching criteria and work in Neon, hosted Gemini evaluated the clauses, and the authorized testnet verifier finalized the task as `SETTLED`. Of the 0.100000 GNOT escrow, 0.098000 went to the worker and 0.002000 went to the fee wallet.

| Event | Confirmed block | Transaction |
| --- | --- | --- |
| Fund and seal | 1,845,272 | [26bd27a2…](https://gno.rpc.testnet.cumulo.me/tx?hash=0x26bd27a28a78fb4a56b1ff79eea7c605f1a0adfcb28f146e6b829c9d4170dd1e) |
| Submit work | 1,845,281 | [9e29bcee…](https://gno.rpc.testnet.cumulo.me/tx?hash=0x9e29bceed3625348f792a7ae9a60a517b3d180fd5431bb33b8b5b832d7f29e51) |
| AI verdict and payout | 1,845,283 | [0bb84b1a…](https://gno.rpc.testnet.cumulo.me/tx?hash=0x0bb84b1ae092782c9b31e653ca724eac6a8033287ac26c50919cc3510dcf7727) |

Open the [published proof](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262). Use **Verify Proof** for the current chain reference. Download the bundle and run `npm run verify:proof -- /path/to/proof.json` to repeat the digest checks offline. For an independent comparison, query the task directly with Gno RPC and check each receipt against its block. The web tests reject tampered archives and report missing confirmed receipts.
