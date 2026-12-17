# Rubric / Proof Circuit

Rubric seals the acceptance criteria for a bounty and locks its GNOT in a Gno.land realm. A worker commits the submission. The verifier returns a ruling for every clause. Approval pays the worker after a 2% fee. Rejection returns the full bounty to the poster. Open tasks can be reclaimed after the deadline. Submitted or held tasks have seven more days for a ruling.

[Live website](https://rubric-protocol-gnoland.vercel.app/) · [Onyx V25 circuit](https://rubric-protocol-gnoland.vercel.app/v25/circuit) · [V25 Proof Explorer](https://rubric-protocol-gnoland.vercel.app/v25/proof?search=) · [Interactive simulation](https://rubric-protocol-gnoland.vercel.app/demo)

## Gno.land mainnet

[View mainnet activity](https://rubric-protocol-gnoland.vercel.app/mainnet) without connecting a wallet. The dashboard shows the confirmed block, pause state, bounty counts, escrow, payouts, refunds, fees and both deployment receipts. It refreshes every 45 seconds while visible. Select **Refresh** for a manual check.

Mainnet deployment link: https://gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit

Mainnet realm or package path: `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit`

**The [mainnet circuit](https://rubric-protocol-gnoland.vercel.app/mainnet/circuit) supports standard bounties up to 0.1 GNOT.** Check the [live verifier and remaining attempts](https://rubric-protocol-gnoland.vercel.app/api/mainnet/circuit/health) before funding. A standard approval pays immediately, less a 2% fee. Gas and storage can exceed the bounty. See [limits and refunds](MAINNET_READINESS.md#limited-mainnet-rollout). The original Onyx deployer [uploaded the package](https://rpc.gno.land/tx?hash=0x936D22128574E1DC6E95E8753E7F51FC8CD30B7BF8EFD946983ACC515ED8B6C9) at block 2,331,374. After it passed [GPAS](https://gpas.gno.land/?path=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit), the approver [activated the realm](https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D) at block 2,332,292 on 16 December 2026 at 19:37:26 UTC. Mainnet uses a twelve-hour vote commitment period. The hosted site uses Onyx V25 for new test bounties and its five-minute panel.

Select **Verify mainnet** in [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof#mainnet) or run `node scripts/verify-mainnet.mjs` from the repository root. This read-only check compares both transactions with their blocks, verifies their hashes and results, checks the storage deposit and reads the current pause state. See the [release record](MAINNET_READINESS.md) for verification details.

## Follow the first mainnet payout

[Watch the 3:24 film](https://rubric-protocol-gnoland.vercel.app/showcase) with English or Hindi subtitles. [Open the same bounty](https://rubric-protocol-gnoland.vercel.app/mainnet/proof/702d950439034efc8ab51faa09479b03) and select **Verify proof**. The creator funded 0.001 GNOT using Adena. The worker submitted with gnokey. Gemini evaluated the explanation of wet-weather tires off chain. The verifier signed the approval. The realm sent 980 ugnot to the worker and 20 ugnot to the fee recipient in separate transfers. Both addresses belonged to the same project wallet for this test. Network costs were separate.

| Signed call | Mainnet block |
| --- | --- |
| [Seal](https://rpc.gno.land/tx?hash=0xC7DFF10B56EC31EAE02E85C3CB567D88C23FFE6DE639C73C66F67BFCEF4FD922) | 2,341,634 |
| [SubmitWork](https://rpc.gno.land/tx?hash=0xC4D86172D3442B29926FCDA13D5CD95ED140EF3F82C088401728A8DAC7DBB94B) | 2,341,649 |
| [RecordVerdict](https://rpc.gno.land/tx?hash=0xA6E9499A652E714057A00C29DE7A24A16BDDDFB8B9CAE0051E39B0067B4CB474) | 2,341,657 |

Run `node scripts/verify-mainnet-payout.mjs` on Node 22+ to compare the public evidence hashes, signed calls, inclusion and bank transfers with mainnet. No wallet is needed. This verifies what the signer recorded, not the accuracy of a model's judgment.

The [review queue](https://rubric-protocol-gnoland.vercel.app/mainnet/circuit?view=review) requires independent on-chain authorization. The [Workflow Garage](https://rubric-protocol-gnoland.vercel.app/mainnet/workflows) covers teams, assignment, revisions, milestones, quorum and dispute actions. See the [operator guide](docs/mainnet-workflows.md) for the distinction between live standard settlement and locally tested workflow controls. New panel creation remains off on the hosted mainnet signer.

## Verified Onyx testnet transactions

**15 December 2026 · V25 now accepts new bounties**

| Onyx block | Admin action |
| --- | --- |
| [1,879,658](https://rpc.onyx.testnets.gno.land/tx?hash=0x75f861e78bf52ecb62d82d92d91d2b139802abd14b977fbdaaf451144dd6d86d) | V25 adopted the V24 verifier and fee recipient. |
| [1,879,766](https://rpc.onyx.testnets.gno.land/tx?hash=0x7bda9a91904c05aaa6ff68347e85a82af2f28bdda237654eeb3a18fe3937c544) | V25 opened with a 0.1 test GNOT limit per bounty. |
| [1,879,796](https://rpc.onyx.testnets.gno.land/tx?hash=0x088ae1c73af9ce5645df684d3048e1059addc39f8ec3ec5ab3e510ff984c11c7) | V24 stopped accepting new deposits. Its existing escrow remains in V24. |

Run `npm run verify:onyx -- --release` from `web/` to check all three transactions against the Onyx RPC. The check reads the confirmed calls, their arguments, the admin address and the block heights without signing anything.

The [live circuit](https://rubric-protocol-gnoland.vercel.app/v25/circuit?view=create) checks the verifier, its gas reserve and the on-chain terms before funding. A V25 panel has five minutes to commit after a dispute opens. Reveals follow that window. Panel members need active reviewer grants on that version. The release did not reinstate temporary QA reviewers.

**15 December 2026 · [V25 five-minute panel payout](https://rubric-protocol-gnoland.vercel.app/v25/proof)**

The [V25 realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v25) settled a 0.1 test GNOT bounty. The project operator used separate QA accounts with gnokey and the Rubric verifier. The [Gemini proposal](https://rpc.onyx.testnets.gno.land/tx?hash=0xeb4d56e37772312d8164a4147348092b4a59840cc985555c69d569cfd4065b8f) was [challenged](https://rpc.onyx.testnets.gno.land/tx?hash=0x1682c1ea0e21a1b21fa38f6079587fe9be42c43b9a0c39472cf5feb59224f241) at 06:52:27 UTC. Two reviewers committed votes before 06:57:27 UTC. The [first reveal](https://rpc.onyx.testnets.gno.land/tx?hash=0xf2b7e5f5169eee57a397dd0fafc69a8e4f843ee2073d0a509a7c205e88a61e95) left the full escrow locked. The [second reveal and settlement](https://rpc.onyx.testnets.gno.land/tx?hash=0x68c167d8b1a666f0a4c9ab9cc70ae3a20bdde00ba5115a2afac3ac38f04c3aee) paid the worker 0.098 test GNOT and the fee wallet 0.002.

Run `npm run verify:onyx -- --panel-v25` from `web/` to compare the [certificate](web/public/proofs/onyx-v25-panel.json) against all eight Onyx transactions. This payout predates the change of operators and retains the original fee address in its receipts.

**15 December 2026 · [V24 twelve-hour panel payout](https://rubric-protocol-gnoland.vercel.app/v24/proof/e9a499ab4a696b75b8ef3d2fb387c47b)**

The project operator used separate QA accounts for this test. The creator [locked 0.1 test GNOT](https://rpc.onyx.testnets.gno.land/tx?hash=0xa0120f50f47d96fa4165e189be8be9611fcf4c0c92495b18e4c24f267e018942) and [challenged the automated proposal](https://rpc.onyx.testnets.gno.land/tx?hash=0x64ed244aafc962f96f3112e3f26adf8cdb88a210eac196ef032f603838b9cdae). Two of three reviewers committed votes at blocks [1,870,190](https://rpc.onyx.testnets.gno.land/tx?hash=0x8a09973e746efa9ffbae347475e0c9092bdfe755b226422db346d88e7f8b5ab6) and [1,870,192](https://rpc.onyx.testnets.gno.land/tx?hash=0x0074941676b72bf54534f293d7d436036dcd2dc7d8ce21eb91f269f788660caa).

Reveals opened at 16:54:58 UTC. The [first vote](https://rpc.onyx.testnets.gno.land/tx?hash=0xff890c21c45c6379b8b1491f820e2e3235ebafe90c286822c2bbfb389f3452ae) kept the full bounty locked. At 17:02:16 UTC the [second vote and payout](https://rpc.onyx.testnets.gno.land/tx?hash=0x4f383e52c258386be20d45112e5866cd9ef8c2e146c07d1167fe759bc5b1e992) reached quorum at block 1,881,976. The worker received 0.098 test GNOT and the protocol received 0.002. The two project-controlled reviewers used gnokey. V24 stayed closed to new deposits.

| V24 reviewer | Temporary grant | Revocation after settlement |
| --- | --- | --- |
| First | [1,881,969](https://rpc.onyx.testnets.gno.land/tx?hash=0xc6710c0a63da35312857738a5af8fe1897a7fee29e313c02cff31feefa118745) | [1,881,978](https://rpc.onyx.testnets.gno.land/tx?hash=0x7d00dc8ab6414cac2edaac8acf1d80e75a6f91fa86e21d5c9774bd7b32c07c69) |
| Second | [1,881,971](https://rpc.onyx.testnets.gno.land/tx?hash=0xefc105b5266faaa9acb995410db5f85f1c4d90fef95566ca5d6ecf57a3c0a009) | [1,881,980](https://rpc.onyx.testnets.gno.land/tx?hash=0xbfc1c13ee1bd7ee09018a1ed8f13c377887db0ab5c167f65756448277cc7f899) |

Open the proof and select **Verify proof** or run `npm run verify:onyx -- --panel --require-settled` from `web/` to check all nine bounty events across eight transactions and both transfers. Both checks are read-only.

V24 keeps its twelve-hour commitment phase on outstanding panels. A reveal requires a current V24 reviewer grant. [Run the five-minute V25 test locally](TESTING.md#five-minute-panel-test).

**15 December 2026 · [Adena and Gemini payout](https://rubric-protocol-gnoland.vercel.app/v24/proof/a42395a0b7c94dcd8500fcd9613397c6)**
Two project QA wallets used Adena 1.24.0 on the production website. The creator [locked 0.1 test GNOT](https://rpc.onyx.testnets.gno.land/tx?hash=0x11900a5d3234c7e2f2115d64f6d0ac0c31feebf62c4ca6ffd888bda3c7ad9f5e). A different wallet [submitted the pit exit explanation](https://rpc.onyx.testnets.gno.land/tx?hash=0x46c8f888615f9bbf778a305c2c4e318dd62e986be0a584f43c3f63387d9d1667). Gemini 3.1 Flash Lite approved it. [Block 1,869,834](https://rpc.onyx.testnets.gno.land/tx?hash=0x2eae606376365dfd2aab14fb5716431b21aea9b58ac8bede98d4cf204b33dc2c) includes both transfers, 98,000 ugnot to the worker and 2,000 ugnot to the protocol.

The V24 tests below used separate project-controlled accounts on `onyx-1`. The agent jobs prepared the CSV and JSON evidence, and worker wallets signed the matching submissions. Both milestones share one funding transaction. The dispute used two verifier keys and a separate reviewer key. The cancelled panel never voted.

| V24 workflow | Settlement block | Test GNOT |
| --- | --- | --- |
| [CSV milestone](https://rubric-protocol-gnoland.vercel.app/v24/proof/711488dde877f374c25153cfd8847fed) | [1869535](https://rpc.onyx.testnets.gno.land/tx?hash=0xa5a6870464a577b10c12f3838087e4052eef75c587263c7320b3fb158e5b5ed4) | 0.049 to worker |
| [JSON milestone](https://rubric-protocol-gnoland.vercel.app/v24/proof/890410673833c35ecf8c85d3b2ac458c) | [1869541](https://rpc.onyx.testnets.gno.land/tx?hash=0x5486413453197128df7f7aa249c44c3b7c4b292e56062ef079b5859c2293f0e1) | 0.049 to worker |
| [Team acceptance and split](https://rubric-protocol-gnoland.vercel.app/v24/proof/a17bb7a16eea6dea8870aadbb9c7f2b6) | [1869549](https://rpc.onyx.testnets.gno.land/tx?hash=0xb16e2b75801dcc6541806774f98c9a9ebac19f83d2238335a91c341458b14e90) | 0.0588 + 0.0392 to contributors |
| [Application, assignment, hold, revision and review](https://rubric-protocol-gnoland.vercel.app/v24/proof/11726d524ac1e87ee4584a82267c95e6) | [1869616](https://rpc.onyx.testnets.gno.land/tx?hash=0x7e4cb692935c096834ebd68bb2e8ea121b9cae1e056218c266629c1e9574c869) | 0.098 to worker |
| [Two verifier votes, dispute and reviewer decision](https://rubric-protocol-gnoland.vercel.app/v24/proof/df41c76106b4f4d2e5a696b36e192240) | [1869661](https://rpc.onyx.testnets.gno.land/tx?hash=0xa1666d7f18167093ac16fd294edc081ba0365d380184355a1568bd4dbcf302b0) | 0.098 to worker |
| [Direct invitation and Gemini verification](https://rubric-protocol-gnoland.vercel.app/v24/proof/d553e95870981208e5684278b81b21a1) | [1869674](https://rpc.onyx.testnets.gno.land/tx?hash=0x38b608dd126294f3382bdf0d01a637c34e0a0d0a5b343a13b7fada8b907216ae) | 0.098 to worker |
| [Panel escrow cancelled before submission](https://rubric-protocol-gnoland.vercel.app/v24/proof/413fe9e31c5d86d48aa48dce3219bf57) | [1869754](https://rpc.onyx.testnets.gno.land/tx?hash=0x440e6238deae3b9f48f7efb539bdd6da556ae7b228ec0a16a7cbcf61177f2bda) | 0.05 returned to poster |

The original four V24 runs below each locked 0.100 test GNOT. Each approval paid 0.098 to the worker and 0.002 to the protocol. Rejection returned 0.100 to the creator. Gas and storage were separate. V1 proofs retain their original realm.

Open a proof to read the criteria, submission and decision. Select **Verify proof** to compare it with the chain. Each block number below opens the corresponding transaction on the official Onyx RPC.

Both [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof#onyx) and [V24 Proof Explorer](https://rubric-protocol-gnoland.vercel.app/v24/proof#onyx) accept bounty IDs and transaction hashes. Expand a record for full hashes. Run `npm run verify:onyx` from `web/` to check the certificates, transfers and supporting transactions against the public app and the Onyx RPC without a wallet.

| Public proof | Seal | SubmitWork | RecordHold | RecordVerdict |
| --- | ---: | ---: | ---: | ---: |
| [V24 · Screenshot review and payout](https://rubric-protocol-gnoland.vercel.app/v24/proof/c71da121c4964185aec5e8afa42cea84) | [1,860,727](https://rpc.onyx.testnets.gno.land/tx?hash=0x55278e0bbf7c3f5e2e672b27576fe417e573ae9e9f76e6b7b7efde83cb646442) | [1,860,739](https://rpc.onyx.testnets.gno.land/tx?hash=0xd3f78d573aa5480b7a59273f4fa17ac140843c0fdd39350a6b75119db3b02913) | [1,860,741](https://rpc.onyx.testnets.gno.land/tx?hash=0x391df4b642b4c6fc9a9894cbe39eab3b36e9def143fa567e0606e4be31aa89c5) | [1,861,043](https://rpc.onyx.testnets.gno.land/tx?hash=0x358abfaa08ea5fb7f174ac5ac1a35bdf5605ea3d5feabdcd2cdfbf1cbf95f3bf) |
| [V24 · Reviewer payout after a hold](https://rubric-protocol-gnoland.vercel.app/v24/proof/fb54a46f7912402690c60bf6710b0822) | [1,858,869](https://rpc.onyx.testnets.gno.land/tx?hash=0xab57e479e7aaaa60a67fd131dc738bdc18169644153e8fd3da8fc0d00142e1ff) | [1,858,878](https://rpc.onyx.testnets.gno.land/tx?hash=0x7ab6af48c1144205ec1fe32c90c41f09ee73039658522189cb4769f564a8315b) | [1,858,880](https://rpc.onyx.testnets.gno.land/tx?hash=0x366320739526ab9f1b60c35507913e59b3975bcae439dadc745aa65e55684fd0) | [1,859,551](https://rpc.onyx.testnets.gno.land/tx?hash=0x3a5859bfc1697bfa171c26c0767f479e8dadde33eecfed6313f13ea548fa1f86) |
| [V24 · Automatic payout after Gemini approval](https://rubric-protocol-gnoland.vercel.app/v24/proof/cdc4476fd86b48d09c09cb5da9f6f635) | [1,858,907](https://rpc.onyx.testnets.gno.land/tx?hash=0xaa34a17aa899f4d89710b93a12af3430ee7daecd31e0036862d548c30705afe7) | [1,858,921](https://rpc.onyx.testnets.gno.land/tx?hash=0x182ac0d90f6b46205bb407b73aa8d8a83dd570b278366e9cbb7e3790a0c2e354) | — | [1,858,923](https://rpc.onyx.testnets.gno.land/tx?hash=0xfc39b57bfc14ac0d7d9bd8ce60d8e82c98a4346629060672d60ae7a955ae2da6) |
| [V24 · Full refund after Gemini rejection](https://rubric-protocol-gnoland.vercel.app/v24/proof/85aed8e8eb9341f588ca98602a30bbd2) | [1,858,828](https://rpc.onyx.testnets.gno.land/tx?hash=0x9975348bf3fbc7cd5e1ccae801ac85a5be9c0edac44872b4ed381e0e0953d1b3) | [1,858,850](https://rpc.onyx.testnets.gno.land/tx?hash=0x1fb9e8b0311a1d6bc6294d4d02786f296fa8522c4fea71215d7c5fd462243940) | — | [1,858,853](https://rpc.onyx.testnets.gno.land/tx?hash=0x90146e412247c5e2c11bc1606fbe469e324b1d5eece23e46cfdb3825c1ae672c) |
| [V1 · Original Onyx payout](https://rubric-protocol-gnoland.vercel.app/proof/c9290d29d5304349a18bd709e74a9262) | [1,845,272](https://rpc.onyx.testnets.gno.land/tx?hash=0x26bd27a28a78fb4a56b1ff79eea7c605f1a0adfcb28f146e6b829c9d4170dd1e) | [1,845,281](https://rpc.onyx.testnets.gno.land/tx?hash=0x9e29bceed3625348f792a7ae9a60a517b3d180fd5431bb33b8b5b832d7f29e51) | — | [1,845,283](https://rpc.onyx.testnets.gno.land/tx?hash=0x0bb84b1ae092782c9b31e653ca724eac6a8033287ac26c50919cc3510dcf7727) |

**Why did the screenshot bounty go to manual review?** The worker submitted only a SHA-256 digest. The input check flagged a visual criterion before model inference and held the entire bounty. The [original screenshot](https://raw.githubusercontent.com/AtharvDhiman/rubric-protocol-gnoland/877d7c2e5a8113b67b04833f2e9128321597eadd/docs/screenshots/homepage.png) was supplied separately after the hold. Its digest matched the submission. The reviewer’s [RecordVerdict transaction](https://rpc.onyx.testnets.gno.land/tx?hash=0x358abfaa08ea5fb7f174ac5ac1a35bdf5605ea3d5feabdcd2cdfbf1cbf95f3bf) contains both transfers.

**Who approved the held bounties?** The project owner approved both QA cases. A dedicated Adena reviewer wallet recorded each decision. Its address was distinct from the creator, worker, automatic verifier and fee recipient. Both proofs retain the original hold and final decision. The administrator revoked temporary reviewer access after each payout.

<details>
<summary>Realm deployments, configuration and QA wallet transactions</summary>

The [original realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit) and [V24 realm](https://onyx.testnets.gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit/v24) have separate histories. The transfers below funded test wallets and covered transaction costs. They are separate from bounty payments.

| Action | Onyx block |
| --- | ---: |
| Upload the original V1 realm | [1,801,428](https://rpc.onyx.testnets.gno.land/tx?hash=0x8746ed4139b7348681f0c3d37069a46ceee0a50168e78cfece5a88bb2bff41d1) |
| Upload the V24 realm | [1,858,612](https://rpc.onyx.testnets.gno.land/tx?hash=0x546f36b81dc969f0c3467faa9154987afe1843cd22fec8f5ec64ef3d5bdc84a0) |
| Configure the V24 verifier and fee recipient (`SetOperators`) | [1,858,702](https://rpc.onyx.testnets.gno.land/tx?hash=0x78432deb625f0c66ff5efd6bc8ef8e0792ee4bda7ffc715d11f6720ffe3a866d) |
| Enable bounties with a 0.100 test GNOT cap (`SetLimits`) | [1,858,786](https://rpc.onyx.testnets.gno.land/tx?hash=0x77b1b8a5133586a2342b11a56b7c9a8ccf38e94e5a83ccef366e427669bbaba6) |
| Top up the QA creator by 0.300 test GNOT | [1,858,897](https://rpc.onyx.testnets.gno.land/tx?hash=0x99051d6f891bed475058342035f5dffe53494d5469bf4bb68a47e6bfdb8a1653) |
| Fund the reviewer reserve with 5.020000 test GNOT | [1,859,513](https://rpc.onyx.testnets.gno.land/tx?hash=0x7580e4231e910a7ea3bfe123db06034c3f4dbcc7d39f86947897797504fefaf7) |
| Grant temporary reviewer permission (`SetReviewer`) | [1,859,534](https://rpc.onyx.testnets.gno.land/tx?hash=0xc701a3219308798324e468451f754a1efe9a39b1d45ada656a4727866103f3df) |
| Revoke reviewer permission (`SetReviewer`) | [1,859,560](https://rpc.onyx.testnets.gno.land/tx?hash=0xe679d9d8b2b16e34b2cb7cfb63a73ed8947e9f352dfe11cf5cc32f1c8d53cdf7) |
| Return the remaining 4.838601 test GNOT to the deployer | [1,859,565](https://rpc.onyx.testnets.gno.land/tx?hash=0x23c007451dd206b09dbdbaee5159dcd4f401d6846d29826676b228e2b02cb331) |
| Top up the screenshot bounty creator by 0.350 test GNOT | [1,860,704](https://rpc.onyx.testnets.gno.land/tx?hash=0x5d27fef3b8ca1fe04536bc8fc800de436c1ed4c2338c04aade88963c154a3721) |
| Fund the QA reviewer with 5.020000 test GNOT | [1,861,023](https://rpc.onyx.testnets.gno.land/tx?hash=0x962461ff9255287c21db6d77c9fadbea3b7ff5b43eeadba12bddf88775f38d4a) |
| Grant reviewer access for the screenshot check | [1,861,032](https://rpc.onyx.testnets.gno.land/tx?hash=0x2cab4b0ff73fa3f6b67955c709e531c11d143c599b9fddb8302f8bbf4ca27907) |
| Revoke reviewer access after settlement | [1,861,052](https://rpc.onyx.testnets.gno.land/tx?hash=0xad6c03a86506bb615ce68cf359058e9dfc15d72289e174c83b75d1e0cc05274a) |
| Return the unused 4.989907 test GNOT to the deployer | [1,861,128](https://rpc.onyx.testnets.gno.land/tx?hash=0xd3d0f9a82b3a4ea69ebbf3a8f959db26a8c829142e6d69f4a1c3a5bf3f007f3d) |

</details>

## How it works

The app displays the rubric, work, review reason and verdict only after their canonical hashes match the realm. Low-confidence or inconsistent output goes to independent review. Provider outages leave escrow awaiting a decision, with a retry delay. An authorized reviewer can sign a hold and rule on every clause using Adena.

Funded work can stall when the parties disagree about the criteria or who controls payment. Gno.land puts the escrow and state transitions in a public realm. Its native Gnoweb interface can display the commitments and balances directly from the chain. Next.js and Vercel provide the web app, Neon stores public evidence and the job queue, and Gemini handles criteria that require judgment.

```mermaid
flowchart LR
  Adena -->|Signed calls| Gno[Gno.land escrow realm]
  App[Next.js on Vercel] -->|Chain and receipt reads| Gno
  App --> DB[(Neon evidence and queue)]
  App --> Checks[Deterministic checks and Gemini]
  App --> Proof[Public proof and export]
```

## Repository guide

Review the [audit](docs/FINAL_AUDIT_REPORT.md), [test results](TEST_REPORT.md), [release gates](docs/FINAL_RELEASE_CHECKLIST.md) and [mainnet checklist](MAINNET_READINESS.md). The live testnet records above cover the listed transactions only.

| Directory | Purpose |
| --- | --- |
| `realm/` and `examples/native-consumer/` | Gno contract, financial invariants and cross-realm tests |
| `web/app/` and `web/components/` | Next.js, React screens and API routes |
| `web/lib/` and `web/scripts/` | Verification, Adena, storage, TypeScript SDK, tests and workers |
| `sdk/python/` and `examples/` | Python client and proof verification |
| `scripts/` and `.github/workflows/` | Deployment, validator and CI |
| `docs/` and `submission/` | Technical guides, evidence and submission drafts |

## Engineering guides

[Implementation status](IMPLEMENTATION_STATUS.md) · [Architecture](ARCHITECTURE.md) · [Smart contracts](SMART_CONTRACTS.md) · [Security](SECURITY.md) · [API and SDK](API.md) · [Deployment and backups](DEPLOYMENT.md) · [Testing and receipts](TESTING.md) · [Hackathon](HACKATHON.md) · [Demo script](DEMO_SCRIPT.md) · [Roadmap](ROADMAP.md)

[Production app](https://rubric-protocol-gnoland.vercel.app/) · [Guided demo](https://rubric-protocol-gnoland.vercel.app/demo) · [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof)

[Hackathon submission packet](submission/DORAHACKS_SUBMISSION.md) · [Project film](https://rubric-protocol-gnoland.vercel.app/showcase) · [Archival walkthrough](submission/demo-video.mp4) · [Execution status](HACKATHON_EXECUTION_STATUS.md)

Use **Verify Proof** to recheck the current task and successful transaction receipts against trusted RPC reads. Download a bundle to rehash its criteria, submission and verdict offline with `npm run verify:proof -- path/to/proof.json` from `web`. The explorer also checks signatures on hold notes and public review requests. Proof verification establishes integrity and settlement. It relies on the chain RPC and authorized decision makers. The [local settlement example](docs/local-proof-example.json) came from a completed payout on the development validator. Select **Load a local validator example** in [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof) to verify a separate [signed refund proof](web/public/examples/local-review-proof.json).

## Screenshots

![Proof Circuit homepage](docs/screenshots/homepage.png)

![Public proof from the local development validator](docs/screenshots/local-proof.png)

## Run the web app

Requires Node.js 22.19 or later and a writable disk for SQLite. The verifier also needs the Gno v1.8.1 CLI and a funded testnet key in an encrypted `gnokey` key store. The development app uses local SQLite. The production Vercel app uses durable Neon Postgres.

```sh
cd web
npm ci
test -e .env.local || cp .env.example .env.local
# Choose the exact Onyx realm below for connected reads.
npm run dev
```

Visit `http://localhost:3000`. Configure Adena for the same chain ID and RPC as the app, and get free test GNOT from the faucet. The circuit displays an unavailable state until it can read a realm. [Adena](https://adena.app/) · [Gno.land faucet](https://faucet.gno.land/) · [Gno network documentation](https://docs.gno.land/resources/gnoland-networks/)

For the automatic verifier, configure a Gemini free-tier key, a funded verifier key, and a random operator token. Set the realm's verifier address using the admin's `SetOperators` action and optionally authorize independent reviewers with `SetReviewer`. Keep the admin separate from the runtime verifier. Run `npm run monitor -- --watch` beside the web process to pick up confirmed submissions and retry recoverable failures. The local monitor uses the same operator token as the web process. Production uses a durable queue, authenticated recovery runs, and a dedicated funded Onyx signer. The server signs only against the verifier address reported by the configured realm. Gemini receives public rubric and submission text. Deterministic checks handle sealed literals and supported public GitHub facts. The model receives no external browsing or transaction authority. Policy `rubric-hybrid-v2.2` binds retries to chain, realm, bounty and evidence. Pit Wall comparisons are advisory. Decisive votes require confidence of at least 70. Review [the trust model](SECURITY.md) before using the system. Never publish secrets in evidence.

On Windows with WSL, set `RUBRIC_GNOKEY_WSL=1` and set `RUBRIC_GNOKEY_BIN` and `RUBRIC_GNOKEY_HOME` to their Linux paths. Back up the evidence database with SQLite's backup mechanism. The chain holds digests and escrow state. Evidence text is stored by the web instance.

## Drive and inspect the circuit

Use the sector navigation to explore the bounty lifecycle. The guided demo at `/demo` simulates funding, checking text, manual review, payout and refund locally.

New rubrics include the category in a version 2 commitment. Older tasks retain their version 1 digest and appear under Uncategorized. My Work filters the full grid before pagination and includes signed activity from the receipt index. Telemetry reports realm totals, signer configuration, gas reserves and daily request usage. The monitor screen shows queue entries, retry timing, the last heartbeat and block coverage.

The monitor reads successful realm events from blocks and hashes the transaction bytes. On a fresh database it starts at block 1 for dev or the latest 21 blocks on other networks unless `RUBRIC_FIRST_BLOCK` is set. Onyx V24 always starts at its deployment block, 1,858,612. Transaction details link to the configured node. The wallet preflight budgets 12 million gas at the current chain rate with a 0.02 GNOT reserve floor and a 5 GNOT storage cap. Adena displays the final fees.

The first hold is a realm transaction. While held, authorized independent reviewers can sign public notes using [Adena SignArbitrary](https://docs.adena.app/integrations/transactions/sign-arbitrary-data). The poster and worker can sign a dispute during the same review window. Pin `RUBRIC_ORIGIN` to the exact public origin. Signed notes and disputes use unique nonces and the configured evidence database. The existing chain deadline and settlement authority apply.

## Onyx testnet

The hosted app keeps [the original circuit](https://rubric-protocol-gnoland.vercel.app/circuit) and [original proofs](https://rubric-protocol-gnoland.vercel.app/proof) on V1. Use [the V24 circuit](https://rubric-protocol-gnoland.vercel.app/v24/circuit) and [V24 proofs](https://rubric-protocol-gnoland.vercel.app/v24/proof) for work already funded there. Check [V25 health](https://rubric-protocol-gnoland.vercel.app/api/v25/circuit/health) for new funding.

Use [Workflow Garage](https://rubric-protocol-gnoland.vercel.app/v25/workflows) for milestones, teams, contributor selection, revisions and reviewer voting. The [Developer Hub](https://rubric-protocol-gnoland.vercel.app/v25/developers), [telemetry](https://rubric-protocol-gnoland.vercel.app/v25/telemetry), passports, wallet sessions and [agent tools](https://rubric-protocol-gnoland.vercel.app/v25/garage) stay in the selected realm. To read the same data from code, select V25 in the [SDK](API.md#selecting-an-onyx-realm).

The scheduled monitor keeps separate receipt checkpoints for all three realms. The queues share the verifier and provider allowance. Immediate verification still runs on a matching submission. See the [monitor settings](API.md#running-the-onyx-monitor).

```dotenv
RUBRIC_CHAIN_ID=onyx-1
RUBRIC_FIRST_BLOCK=1801428
RUBRIC_RPC=https://rpc.onyx.testnets.gno.land
RUBRIC_REALM=gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit
RUBRIC_EXPLORER=https://onyx.testnets.gno.land
```

Start with [read-only Onyx preflight](DEPLOYMENT.md#onyx-approval). Both public networks default to check mode and public packages bootstrap paused. To use a local validator, use chain ID `dev` and its local RPC. The script inserts the wallet address in the realm path and bootstrap admin. The address in the source realm is Gno's known development fixture.

The mainnet namespace is occupied. Use the [read-only verification steps](DEPLOYMENT.md#mainnet-deployment-checklist). Do not repeat the upload.

## Verification

```sh
cd web
npm run lint
npm run typecheck
npm test
npm run build
```

For live verifier tests, set `GEMINI_API_KEY` in your environment and run `npm run test:live`. To include the live cases in the full `npm test` suite, set `RUN_JUDGE_TESTS=1` as well. The default suite checks input validation offline. See [Testing](TESTING.md) for details.

For escrow integration, deploy the realm to a funded local Gno validator, configure the app with the local admin fixture key, and run `npm run test:e2e` with the same key settings and operator token. The integration script refuses public networks.

Proof Circuit was adapted from the supplied HTML sketch and the pacing of the Superteam winter challenge reference. Racing photography was generated for this project. Protocol source was adapted from the original Rubric repository. [Source lineage](https://github.com/AtharvDhiman/rubric-protocol-coingecko/tree/2c1116e) · [Winter Challenge](https://vn.superteam.fun/winter-challenge/)

## Rubric Protocol 2.0

[Circuit Workbench](https://rubric-protocol-gnoland.vercel.app/workbench) prepares editable acceptance criteria and privately audits worker drafts. [Proof Explorer](https://rubric-protocol-gnoland.vercel.app/proof) shows the receipt timeline, chain verification and public wallet profiles.

[V2 architecture](docs/V2_ARCHITECTURE.md) · [Evidence adapters](docs/EVIDENCE_ENGINE.md) · [Native integration](docs/GNO_SDK.md) · [Feature matrix](docs/HACKATHON_FEATURE_MATRIX.md) · [Development report](RUBRIC_V2_FINAL_REPORT.md)

### Independent verifier release

The local validator suite exercises three sealed verifier wallets and a 2-of-3 or 3-of-3 voting threshold. Verifiers prepare a report and sign the resulting vote with their own wallet. A matching verdict starts a challenge window. Split votes or a voting timeout route the bounty to independent review.

Run the signed validator suite from the repository root after building `web` and installing Gno v1.8.1. Set `GNOROOT` to the matching source tree and put `gno`, `gnokey` and `gnoland` on `PATH`. The suite creates its own local wallets, validator and SQLite database.

```sh
bash scripts/test-quorum-stack.sh
```

[Development report](DEVELOPMENT_REPORT.md) · [Public API](API.md) · [Testnet deployment](TESTNET_DEPLOYMENT.md) · [Technical demo](HACKATHON_DEMO.md)


## V2 Engineering Completion Documentation & Architecture Guides

- [Multi-Provider AI Architecture](docs/MULTI_PROVIDER_AI.md) · [Optional Local Model Integration](docs/LOCAL_MODEL_INTEGRATION.md)
- [Independent Verifier Quorum Network](docs/VERIFIER_NETWORK.md) · [Autonomous Agent Automation](docs/AGENT_AUTOMATION.md)
- [Wallet Relationship Graph Analysis](docs/WALLET_GRAPH_ANALYSIS.md) · [Advanced Risk Engine](docs/ADVANCED_RISK_ENGINE.md)
- [Evidence Availability & Replication](docs/EVIDENCE_AVAILABILITY.md) · [Remote Verification Security](docs/REMOTE_VERIFICATION_SECURITY.md)
- [Operator Disaster Recovery Runbook](docs/DISASTER_RECOVERY.md) · [Performance & Resource Benchmarks](docs/PERFORMANCE_BENCHMARKS.md)
- [Final Engineering Tracker](FINAL_ENGINEERING_TRACKER.md) · [Final Engineering Report](FINAL_ENGINEERING_REPORT.md)
