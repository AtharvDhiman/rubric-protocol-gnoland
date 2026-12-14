# Independent verifier network

The [candidate realm](../realm/proofcircuit.gno) exposes `SealWithQuorum`. The original Onyx `/proofcircuit` path predates quorum support. Check `quorum-version` on the configured realm before using the [Verifier Control Center](../web/app/verifiers/page.tsx). A compatible realm returns `rubric-quorum-v1`. The project does not infer capability from a package suffix.

## On-chain lifecycle

```mermaid
stateDiagram-v2
  [*] --> OPEN: SealWithQuorum
  OPEN --> SUBMITTED: Worker commits submission
  SUBMITTED --> SUBMITTED: CastVerifierVote
  SUBMITTED --> PROPOSED: Matching votes reach threshold
  SUBMITTED --> HELD: ReferVerifierQuorum after timeout or impossible agreement
  PROPOSED --> DISPUTED: Losing party challenges
  PROPOSED --> Final: FinalizeVerdict after cutoff
  DISPUTED --> Final: Independent review or eligible expiry
  HELD --> Final: Independent review or eligible expiry
```

1. The admin enables verifier addresses with `SetQuorumVerifier`. The poster selects three distinct eligible wallets and seals a threshold of two or three plus a challenge window of 6–48 hours. Profile registration in the web app grants no on-chain eligibility.
2. `SubmitWork` starts a 24-hour vote window. Each selected wallet gets one vote tied to the exact submission. The vote includes a report digest, decision and integer confidence between 70 and 100.
3. Matching decisions form a proposed verdict that commits the vote transcript. During the challenge period the escrow stays locked. If agreement becomes impossible or the vote period expires, a separate `ReferVerifierQuorum` transaction can route the submission to a reviewer before the grace deadline.
4. An unchallenged proposal needs a `FinalizeVerdict` transaction. An eligible reviewer can decide a dispute. The outcome can pay the worker or refund the poster.

Three keys can belong to a single operator. Operational independence depends on separate people, keyrings and evaluation environments. Different providers can also share an underlying model.

## Web and CLI paths

A signed web session can claim a job through `/api/v2/verifiers`. A claim lasts 180 seconds. Expired tokens cannot finish or release a job. These database leases coordinate web work only. The [CLI runner](../web/scripts/verifier-runner.ts) reads eligible jobs from `/api/v2/quorum` and checks the roster, time, conflicts and commitments against its own configured RPC. It checks the assignment again before signing.

Run the following from `web/` in a Bash shell with the project dependencies and `gnokey` installed. The environment must point at the intended application and the same active realm. Use an isolated test keyring. The following command creates a private directory for prepared reports and requests a single pass without broadcasting.

```bash
: "${RUBRIC_CHAIN_ID:?Set the exact chain ID}"
: "${RUBRIC_RPC:?Set the trusted RPC origin}"
: "${RUBRIC_REALM:?Set the exact realm package path}"
: "${RUBRIC_APP_ORIGIN:?Set the HTTPS or local app origin}"
: "${RUBRIC_GNOKEY_HOME:?Set the verifier keyring directory}"
: "${RUBRIC_VERIFIER_KEY:?Set the verifier key name}"
export RUBRIC_CHAIN_ID RUBRIC_RPC RUBRIC_REALM
reports=$(mktemp -d)
npx --no-install tsx scripts/verifier-runner.ts \
  --origin="$RUBRIC_APP_ORIGIN" --home="$RUBRIC_GNOKEY_HOME" \
  --key="$RUBRIC_VERIFIER_KEY" --provider=deterministic --out="$reports" --once
```

- The default deterministic mode checks supported evidence and refers semantic clauses for review. Choosing a model provider can send evidence to that provider. Review [model configuration and costs](MULTI_PROVIDER_AI.md) first.
- `--auto-vote` explicitly enables signing and broadcasting. It requires a locally supplied `RUBRIC_GNOKEY_PASSWORD`, an existing writable `--out` directory and chain `dev` or `onyx-1`. Never include passwords in command arguments, source control or logs. A broadcast uses network resources.
- The runner stores a uniquely named report before signing. If publication fails after the transaction, retain the report and transaction hash. Check the on-chain vote before retrying publication through `/api/v2/quorum`. The API checks the report digest against that vote. The returned `receiptIndexed` flag reflects indexing progress.
- For a specific assignment, [prepare-verifier-vote.ts](../web/scripts/prepare-verifier-vote.ts) accepts an app origin, bounty ID, assigned verifier address and unused output filename. It prepares a report without a signing key. Semantic criteria require a configured Gemini provider.
- A preparation report or successful HTTP response alone leaves the escrow unchanged. Verify the current proposal or final outcome through the chain and [proof archive checks](../ARCHITECTURE.md).

For an isolated, reproducible signed workflow, see [the local validator harness](../scripts/test-quorum-stack.sh). Its generated test wallets and local transactions establish no public deployment or operational independence.
