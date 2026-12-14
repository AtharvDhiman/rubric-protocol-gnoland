# Software deployment record

The approved Onyx realm remains `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit`. Production keeps this exact path for standard escrow and its historical proofs.

## Local candidate

- Realm `gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/proofcircuit/v23` deployed on the loopback validator at block **1154**.
- Deployment transaction `bcc74adcdfaec908a0019457c56f67a69edd40678fa0ed065f62bd19feb11177`, with **69,275,038 gas**, **86,267 bytes** of state deposit and **8,826,700 test micro-GNOT** total charged.
- Native evidence checks independently matched the typed deployment transaction to the active package, read the sealed 200 basis point fee, and hashed the deployed source file as `5ac75f55a3794435db558ac5fabcfd6e044f0a2c3e6d55657c5b08c2d90f7230`.
- A separate native consumer uploaded at block **1112** and directly read statistics from the local v22 package via a Gno import. The package uses the same native query interface as v23.
- The majority-governed native consumer deployed against v23 at block **1330**. Two independent committee signatures approved a real local payout. One vote preserved the pending state, and the realm rejected an outsider, an incorrect verdict commitment and a repeat vote.

The candidate version marker is exposed through the workflow API. Frontend writes remain gated to a compatible configured realm. Release validation never requires modifying the approved original package.

## Hosted release

Git revision `f916219` received a successful [Vercel production deployment](https://vercel.com/ayushdhiman9997-8957s-projects/rubric-protocol-gnoland/2ockytDPyACNaYSY6N5wzJAjkD5X). Its [Verify workflow](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49263821535) passed both jobs. Hosted smoke tests confirmed new pages on Chrome desktop and Firefox mobile, Neon connectivity, isolated wallet sessions, the original Onyx realm and a fresh reference for the earlier payout.

The live public GitHub webhook acknowledged a signed ping and a real completed CI workflow, both with HTTP 202. Its public feed returned the recorded workflow link from Neon. [GitHub feed](https://rubric-protocol-gnoland.vercel.app/api/v2/github/events?repo=AtharvDhiman/rubric-protocol-gnoland)

The final software revision `1adec6d` also passed [GitHub Actions](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49265210292) and received a successful [production deployment](https://vercel.com/ayushdhiman9997-8957s-projects/rubric-protocol-gnoland/3SC6kZTWaZXdm6s1QavG1fxuPKL5). Fresh desktop and mobile smoke checks confirmed the production site, secure signed wallet session and exact public payout reference.

## Reproduce a local deployment

Use a running local Gno node and a funded development key. Set `GNOROOT` to the matching Gno source directory and put `gno`, `gnokey`, `curl` and `node` on PATH.

```bash
RUBRIC_DEV_VERSION=v23 bash scripts/deploy-realm.sh dev http://127.0.0.1:26657 key-name g1YOURLOCALADDRESS
```

Configure the app's `RUBRIC_REALM` to the resulting path and run the test scripts in `web/scripts`. The observed gas and deposit above apply to the measured local validator.


## V2 Engineering Completion Production Release (`dpl_33ACg7kmn8oawieqFuH7fN3qLroT`)

- **Vercel Production Alias**: `https://rubric-protocol-gnoland.vercel.app` (immutable deploy `https://rubric-protocol-gnoland-3e4gue5md.vercel.app`, status `READY`).
- **Live Production Endpoint Checks**: HTTP 200 observed on `/api/circuit/health`, `/api/proof?id=c9290d29d5304349a18bd709e74a9262&verify=1`, `/api/v2/verifiers`, `/api/v2/ai/providers`, `/api/v2/risk`, `/api/v2/agents/jobs`, `/api/v2/metrics?days=7`, `/api/v2/podium`, `/api/v2/github/subscriptions`, `/api/v2/evidence/manifests?task=c9290d29d5304349a18bd709e74a9262`.
- **Live Production Browser Verification**: Chrome 1440px and Firefox 390px passed all 3 suites (`browser-smoke.mjs`, `test-artifact-browser.mts`, `browser-v2-smoke.mjs` including Web Worker OCR & WCAG A/AA `axe-core` checks) with zero CSP/console errors or horizontal overflow.
- **Public Onyx V24 Status**: Preflight `--check` passed (`v24` absent, balance `27.1043 test GNOT`, local validator deployment cost `10.0508 test GNOT`), broadcast deferred by owner choice pending local passphrase execution. Legacy realm continues serving production safely without breaking existing proofs.
