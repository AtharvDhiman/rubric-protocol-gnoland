# Native Rubric consumer

This Gno realm demonstrates on-chain composition and majority approval of verified contribution records. Replace the demo import in `contract.gno` with the local Rubric package path. Match the bootstrap address to the consumer realm deployer, declare the consumer's own `gnomod.toml`, and upload with a funded development wallet.

The bootstrap wallet initializes two other unique committee wallets. A participant votes by task ID and exact final verdict commitment. Rubric must return a confirmed payout, and two separate committee signatures must approve the same record. This consumer never receives or distributes the bounty escrow.

From Gnoweb or `vm/qrender`, query `stats` and `voted/<bounty-id>`. Another Gno package can import `ApprovedContribution` when it needs the attestation. Replays, unauthorized voters and unsupported commitments are rejected by the consumer realm.
