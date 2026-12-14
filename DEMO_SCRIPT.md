# Four-minute Gnome Tavern demo

**0:00–0:35 · The problem.** Open the live homepage. Explain how a creator and worker agree on testable criteria before the reward is locked. Open the live circuit and show Onyx as the connected network.

**0:35–1:25 · Fund and submit.** In one Adena profile, configure Onyx, choose a small testnet reward, add a literal criterion and a semantic criterion, and use **Seal**. Check the realm, amount and fee in Adena. In a different profile, connect a second funded testnet wallet and submit text that satisfies both criteria. Save the task ID and both transaction hashes. Have the confirmed public bounty open in a second tab so a recorded demo can continue while the new run confirms.

**1:25–2:20 · AI and payment.** Open [the confirmed payout](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262). Show the exact criterion results and canonical hashes, then open the settlement receipt. Narrate the 0.100000 GNOT deposit, 0.098000 worker payment and 0.002000 fee. Show the actual Onyx block and transaction.

**2:20–3:05 · Verify the record.** Click **Verify Proof**, show the fresh realm state and confirmation of each receipt, and export the JSON. Show the matching digests with `npm run verify:proof -- /path/to/proof.json` if time permits. Open the Onyx realm and its `:stats` read, then show wallet activity and telemetry in the app.

**3:05–3:45 · Dispute and native pages.** Use the next candidate on a local validator or run `gno test -root-dir "$GNOROOT" -run TestChallengeRetainsEscrowAndIndependentReviewerResolves -v .` from `realm`. The test proposes a rejection, the worker disputes, and an authorized independent reviewer approves the exact committed submission. The escrow stays locked until that decision and the actual Gno VM test banker pays once. In the local demo, open `:bounty/<id>` and `:wallet/<worker>` to show challenge and payout activity. Label local scenes clearly.

**3:45–4:00 · Close.** Show the public repo and deployment URLs. State the actual mainnet approval and submission status at recording time.

For an interactive secondary run, deploy the candidate to a local test validator, authorize distinct verifier and reviewer accounts, then use **Seal with challenge**. The verifier proposes a rejection, the worker publishes a challenge, and the reviewer approves through the independent review queue. The expected terminal state is `SETTLED` with the proposal and dispute commitments retained. The public Onyx demo continues to use the original realm.
