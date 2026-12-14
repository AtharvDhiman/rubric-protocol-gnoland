# Gno and client SDKs

The isolated candidate exposes read-only `QueryBounty`, `GetBountyStatus`, `ReadProofCommitment`, `VerifySettlement`, `GetProtocolStats`, `GetWalletReputation`, `QueryMilestones` and `QueryDisputeStatus`. An integration should import the exact approved candidate path once it has been released. Authoritative user writes remain origin-restricted.

```gno
func RewardWasPaid(bountyID, digest string) bool {
    return proofcircuit.VerifySettlement(bountyID, digest)
}
```

The testable TypeScript source also supports chain and realm queries. The [Python client](../sdk/python/rubric_client.py) reads bounties, portable proofs, chain references and wallet passports. It checks the rubric and work digests offline. Use TypeScript Proof Explorer for full verdict, signature and receipt comparison.
