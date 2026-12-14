# Rubric Python client

The client uses the Python standard library. It makes read-only requests and can prepare unsigned `SubmitWork` arguments locally. It never needs a wallet secret.

## Verify the existing Onyx settlement

From the repository root, run the [example](../../examples/discover.py) with the known testnet deployment and RPC.

```sh
python -B examples/discover.py --bounty c9290d29d5304349a18bd709e74a9262 --rpc https://rpc.onyx.testnets.gno.land --realm gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
```

Without arguments this command lists open bounties. With only `--bounty` it prints the proof JSON. With all three fields it checks the exported task, protocol fee, workflow, quorum and evidence against the caller's RPC. It returns exit code 1 on a mismatch and 2 on an input or service error.

The block number is the observed chain head before the read. The RPC can advance during verification. A terminal state can be either a payout or a refund. Check the status and [transaction receipts](../../TESTING.md#public-onyx-run) before attributing a payment. The [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof) also checks transaction provenance and supplied review signatures.

## Use from Python

Run this from `sdk/python`. Always pin the deployment when verifying a third-party export. Obtain its realm and RPC independently of the supplied JSON.

```python
from rubric_client import RubricClient, verify_chain_state, verify_evidence

client = RubricClient("https://rubric-protocol-gnoland.vercel.app", timeout=12, max_retries=2)
proof = client.proof("c9290d29d5304349a18bd709e74a9262")
print(verify_evidence(proof))
print(verify_chain_state(
    proof, "https://rpc.onyx.testnets.gno.land",
    trusted_realm="gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit",
))
```

- `verify_evidence` checks the rubric and work digests offline. A missing field returns `None`.
- `verify_quorum` validates an exported transcript and any supplied reports. `verify_chain_state` additionally requires a report for every recorded vote before it returns `evidence_matches=True`.
- `prepare_agent_submission(bounty_id, text)` returns normalized content and the two unsigned method arguments. Preserve the content separately. Only its digest travels in the call.
- `bounties` and `verifier_jobs` accept a `cursor` from the prior response's `nextCursor`. The marketplace accepts reward or deadline sorting without a cursor.

The client accepts HTTPS or a local loopback HTTP origin. It refuses redirects and responses above 300,000 bytes. Temporary read errors use exponential backoff with a limit of three retries. Run `python -B -m unittest -v` from this directory to verify the client offline.
