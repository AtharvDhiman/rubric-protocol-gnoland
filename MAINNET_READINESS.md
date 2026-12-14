# Mainnet readiness

Mainnet has had no transaction from this release. Development and the signed release checks use local test coins, while the existing public certificate uses Onyx test coins. The application restricts automated signing to authorized development or Onyx configurations.

## Controls and open gates

| Check | Status |
| --- | --- |
| Escrow and rounding | Gno tests cover exact fees, conservation, payout, refund, cancellation, timeout, role changes and duplicate vote prevention. |
| Signed release | Local validator checks include independently signed votes, held conflicts, a challenged verdict, payout and public proof reconstruction. |
| Immutable package | A versioned local package was deployed. Public candidate upload and activation still require the Onyx deployer’s authorized signature. |
| Independent review and secret hygiene | The project has internal security and regression tests. Independent audit, operator recovery rehearsal and confirmation of the older token-like value’s revocation remain open. |
| Funding and production enablement | Mainnet funding and deployment are outside the current release. The Gno CLI requires explicit simulation and broadcast modes with configured caps. |

The preflight script in [scripts/deploy-realm.sh](scripts/deploy-realm.sh) validates the chain, package availability, wallet balance and fee floor before signing on mainnet. Its default is the read-only `--check` mode. The 85 million gas budget reflects the locally measured candidate upload. Actual mainnet storage and fees would have to be confirmed in a separately authorized simulation.
