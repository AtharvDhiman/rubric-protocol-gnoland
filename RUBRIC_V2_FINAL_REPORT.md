# Rubric Protocol 2.0 development report

> Historical snapshot. See [current validation](TEST_REPORT.md) and [deployment procedure](DEPLOYMENT.md) for the current measurements, flags and authorization gates. Public uploads now default to read-only checks and start paused.

## Baseline and delivered scope

The baseline was `d54e780`. Onyx, Vercel, Neon, the durable verifier queue and legacy public proofs were already working. The release adds an opt-in Gemini and local Circuit Builder, private Race Engineer checks against sealed criteria, public GitHub issue import, structured JSON and authenticated Gno event evidence, an adaptive verification trace, a bounded JSON agent reference workflow, Race Passport, ranked bounty suggestions, a browser-local activity center and Race Replay. The V2 APIs reuse existing database scopes and tables. No production migration or escrow transfer was introduced.

The candidate contract adds atomic milestone funding and opt-in permissioned commit/reveal panels. These methods and native views run under the local versioned realm. User roles retain authority over funding and evidence publication. The Vercel application uses the original Onyx realm.

[Source and limitation matrix](docs/HACKATHON_FEATURE_MATRIX.md) · [System architecture](docs/V2_ARCHITECTURE.md) · [API and data model](docs/API_REFERENCE.md) · [Security](docs/SECURITY_MODEL.md)

## Validation

- Vitest passed 153 tests. Seven live-provider cases were skipped by the default suite and run in the dedicated provider suite.
- Eight Gno tests passed, including incremental escrow conservation, quorum settlement, prior challenge behavior and legacy holds and refunds.
- The Gemini suite passed 26 tests on rerun. The first run held one semantic fixture that expected an automatic rejection. The guard was preserved.
- Chromium desktop and Firefox mobile smoke checks passed with the workbench and existing accessibility checks.
- Both Python SDK tests passed. The historical settlement and local challenge archives retain their original verification format.
- npm audit reported zero known dependency vulnerabilities in the installed dependency tree.
- The local browser-independent integration exercised real Gemini and signed transfer on the disposable validator, commitment matching, signed hold review, expiry and dispute resolution. Local dispute settlement transaction was `8da93d87c69995f7ccae4ed59bf636f2ffa1e4c0cd9483d627abd2a381cf9c56`.
- The Gemini draft endpoint produced three validated suggestions after the request deadline was raised above the provider's 10-second minimum.
- Mobile Chromium opened and decoded the share QR, advanced Race Replay, verified a settled certificate and fetched its PNG badge. A nonexistent proof returned HTTP 404.
- The synthetic 10,000-row SQLite filter benchmark measured p50 **2.239 ms** and p95 **2.914 ms** across 75 reads. Production-scale capacity was not measured.

[Full test commands](docs/TEST_REPORT_V2.md) · [Performance notes](docs/PERFORMANCE_REPORT.md)

## Deployment evidence

| Network | Verified state |
| --- | --- |
| Production Vercel | V2 web release `c6e2d9d` served Workbench, generated validated Gemini criteria, imported a confirmed public GitHub issue, returned the Race Passport and rechecked the legacy Onyx settlement. [Release CI](https://github.com/AtharvDhiman/rubric-protocol-gnoland/actions/runs/49246765345) |
| Public Onyx | Original realm is active. Official GPAS reports passed, with a verdict at 13 December 2026, 18:45:56 UTC. The real historical payout still has three confirmed receipts. |
| Development candidate | The end-to-end run used `gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/proofcircuit/v2`. The final candidate including the fee-recipient conflict guard was deployed as `/v21` under the same local namespace at block 89. Upload hash `09f53e9f1a880cb3b4e60256a9bd9c9cb0fdaea298f996fb928cbea57b590785`. Gnoweb served the overview. |
| Public candidate | The versioned Onyx upload and public candidate approval are pending owner key access and deployment. |
| Mainnet | Latest read-only preflight at block 2,275,568 found 0 available GNOT and an absent package path. Simulation, broadcast, approval and transactional functionality remain pending. |

The final local V2 upload used 51,886,085 gas units and 66,925 bytes of storage. This is local validator evidence. The deployment script now requests 60 million gas units. Its mainnet default preflight budget is 10.06 GNOT including the maximum storage deposit. A funded mainnet simulation is required for an actual deposit and fee estimate.

[Live app](https://rubric-protocol-gnoland.vercel.app/) · [Confirmed payout](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) · [Official Onyx GPAS](https://gpas.onyx.testnets.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) · [Public transaction table](TESTING.md#public-onyx-run)

## Remaining work and owner actions

Engineering functionality is available within the tested feature scope. Unfinished marketplace, evidence, collaboration and infrastructure areas are listed individually in the [feature matrix](docs/HACKATHON_FEATURE_MATRIX.md).

Hackathon mainnet eligibility remains blocked. Organizer rules require a live mainnet deployment and list the final screening cutoff as 16 December 2026, 06:30 IST and the final submission deadline as 18 December 2026, 06:30 IST. The owner can unlock the existing testnet key for isolated Onyx simulation. Mainnet requires sponsored funds and explicit authorization after reviewing the simulation, followed by package approval and the confirmed URL in the submission. [Official event](https://dorahacks.io/hackathon/gnome-tavern/detail) · [Continuation commands](DEPLOYMENT.md)

Additional personal spending in this implementation was **₹0**. No mainnet funds were spent. The existing free provider credentials and disposable local fixtures were used. The superseded submission work remains outside the V2 release.
