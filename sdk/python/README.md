# Rubric Python client

The client uses the Python standard library. It makes read-only requests and can prepare unsigned `SubmitWork` arguments locally. It never needs a wallet secret.

## Choose a deployment

Choose `version="V25"` for the Onyx realm with a five-minute reviewer commit window. Keep the original version when looking up an existing bounty. The default remains `"V1"` for compatibility.

| Version | Realm constant | Example bounty ID |
| --- | --- | --- |
| `V25` | `ONYX_V25_REALM` | `b72bec1d95ccd352981d48041568cbb5` |
| `V24` | `ONYX_V24_REALM` | `c71da121c4964185aec5e8afa42cea84` |
| `V1` | `ONYX_V1_REALM` | `c9290d29d5304349a18bd709e74a9262` |

The client checks the deployment identity on circuit, workflow, passport, quorum and individual proof reads. A versioned request stays on its own API even if that deployment is unavailable.

```python
from rubric_client import ONYX_V25_REALM, RubricClient, verify_chain_state

client = RubricClient("https://rubric-protocol-gnoland.vercel.app", version="V25")
bounty = "b72bec1d95ccd352981d48041568cbb5"
proof = client.proof(bounty)
print(client.health())
print(client.chain_reference(bounty)["receipts"])
print(verify_chain_state(
    proof, "https://rpc.onyx.testnets.gno.land", trusted_realm=ONYX_V25_REALM,
))
```

Use `search_proofs` with a bounty ID, wallet address or transaction hash. The client accepts hexadecimal and base64 hashes. `proof_badge_url` builds the image URL for a settled proof. The server verifies settlement when the image is requested.

The Python client supports public reads of agent profiles, the agent directory, job listings, recommendations, verifier profiles, protocol telemetry, risk analysis and contributor rankings. Signed-in activity, team membership and verification run history use the TypeScript client with a same-origin wallet session.

`evidence_availability(task_id)` reports storage and commitment status. `export_portable_archive(task_id)` requests the public manifest export and checks its task ID, visibility and SHA-256 digest. Use `verify_chain_state` on the separate proof for an independent chain check.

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
