# Independent Verifier Quorum Network

The Rubric Proof Circuit V24 contract introduces multi-verifier quorum settlement alongside the Verifier Control Center (`/verifiers`), `/api/v2/verifiers`, and standalone CLI runner (`web/scripts/verifier-runner.ts`).

## Lifecycle Flow

```mermaid
stateDiagram-v2
  [*] --> Assigned: SealQuorumBounty (3 verifiers, threshold 2 or 3)
  Assigned --> Claimed: Verifier claims job lease (/api/v2/verifiers)
  Claimed --> Expired: Lease timeout recovered (recover-timeouts)
  Claimed --> VotePrepared: Independent report + SHA-256 digest generated
  VotePrepared --> CastVote: Wallet signs CastVerifierVote on-chain
  CastVote --> Proposed: Threshold quorum reached
  CastVote --> Referable: Vote deadline exceeded without quorum
  Referable --> ReviewerFallback: ReferVerifierQuorum transfers to independent human review
  Proposed --> Settled: Challenge window closes unchallenged
```

## Components

- **Registration & Heartbeat**: Verifiers register capabilities, supported bounty categories, model mode (`gemini`, `openai-compatible`, `ollama`, `deterministic`), and availability in `verifier_profiles`.
- **Job Leasing & Timeout Recovery**: `claimVerifierJob` issues atomic UUID lease tokens (`180s` expiry) in `verifier_jobs`. `recoverStaleVerifierJobs` marks expired unsubmitted claims for safe re-claim.
- **Conflict-of-Interest Guards**: Both `proofcircuit.gno` and `/api/v2/verifiers` reject participation by bounty posters, workers, team split recipients, protocol admin, or single-judge operators.
- **Isolated CLI Runners**: `npx tsx web/scripts/verifier-runner.ts` executes per-verifier polls with independent key aliases, configurable providers, and local policy rules.

## Honest Trust Assumptions

- **Single Operator Multiple Keys Caveat**: Controlling three distinct Gno keys under a single person or single server process **does not establish operational independence**. Genuine decentralization requires separate operators, separate hosts/keyrings, and independent verification environments.
- **Public Onyx Capability Note**: Quorum transactions execute on local V24 validator deployments and V24 testnet namespaces (`.../proofcircuit/v24`) once deployed and activated; the legacy approved Onyx realm operates without quorum endpoints until V24 activation.
