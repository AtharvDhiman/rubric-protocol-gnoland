import { transactionHash, type CircuitNetwork, type Receipt } from "./circuit";
import { onyxV24Realm } from "./onyx-v24";
import { onyxWorkflows } from "./onyx-workflows";
import { onyxRPC } from "./server/rpc";

// Both local proof routes must resolve to the published realms.
export function hasOnyxArchive(net: Pick<CircuitNetwork, "chainId" | "realm">) {
  return net.chainId === "onyx-1" && net.realm + "/v24" === onyxV24Realm;
}

export type OnyxReceipt = Pick<Receipt, "method" | "height" | "hash">;
export type OnyxProof = {
  id: string;
  version: "V1" | "V24";
  title: string;
  reviewNote?: string;
  method: "human" | "ai" | "quorum" | "panel" | "cancel";
  workflow?: {
    route: string;
    projectId?: string;
    shares?: { wallet: string; amount: number }[];
  };
  status: "SETTLED" | "REFUNDED";
  amount: number;
  feeBps: number;
  receipts: OnyxReceipt[];
};

// Public Onyx receipts only. The explorer still fetches each certificate and
// verifies its commitments through the API for the selected realm.
export const onyxProofs: OnyxProof[] = [
  {
    id: "c71da121c4964185aec5e8afa42cea84",
    version: "V24",
    title: "Homepage screenshot check",
    reviewNote: "The worker submitted only a SHA-256 digest. The verifier held the bounty for visual review. The owner approved the matching screenshot supplied after the hold. The QA reviewer signed through Adena and the admin revoked access after payout.",
    method: "human",
    status: "SETTLED",
    amount: 100000,
    feeBps: 200,
    receipts: [
      { method: "Seal", height: 1860727, hash: "55278e0bbf7c3f5e2e672b27576fe417e573ae9e9f76e6b7b7efde83cb646442" },
      { method: "SubmitWork", height: 1860739, hash: "d3f78d573aa5480b7a59273f4fa17ac140843c0fdd39350a6b75119db3b02913" },
      { method: "RecordHold", height: 1860741, hash: "391df4b642b4c6fc9a9894cbe39eab3b36e9def143fa567e0606e4be31aa89c5" },
      { method: "RecordVerdict", height: 1861043, hash: "358abfaa08ea5fb7f174ac5ac1a35bdf5605ea3d5feabdcd2cdfbf1cbf95f3bf" },
    ],
  },
  {
    id: "fb54a46f7912402690c60bf6710b0822",
    version: "V24",
    title: "Timed pit-stop handover",
    reviewNote: "The owner approved both criteria through a dedicated QA reviewer wallet. Reviewer access was revoked after payout.",
    method: "human",
    status: "SETTLED",
    amount: 100000,
    feeBps: 200,
    receipts: [
      { method: "Seal", height: 1858869, hash: "ab57e479e7aaaa60a67fd131dc738bdc18169644153e8fd3da8fc0d00142e1ff" },
      { method: "SubmitWork", height: 1858878, hash: "7ab6af48c1144205ec1fe32c90c41f09ee73039658522189cb4769f564a8315b" },
      { method: "RecordHold", height: 1858880, hash: "366320739526ab9f1b60c35507913e59b3975bcae439dadc745aa65e55684fd0" },
      { method: "RecordVerdict", height: 1859551, hash: "3a5859bfc1697bfa171c26c0767f479e8dadde33eecfed6313f13ea548fa1f86" },
    ],
  },
  {
    id: "cdc4476fd86b48d09c09cb5da9f6f635",
    version: "V24",
    title: "Write a racing glossary entry",
    method: "ai",
    status: "SETTLED",
    amount: 100000,
    feeBps: 200,
    receipts: [
      { method: "Seal", height: 1858907, hash: "aa34a17aa899f4d89710b93a12af3430ee7daecd31e0036862d548c30705afe7" },
      { method: "SubmitWork", height: 1858921, hash: "182ac0d90f6b46205bb407b73aa8d8a83dd570b278366e9cbb7e3790a0c2e354" },
      { method: "RecordVerdict", height: 1858923, hash: "fc39b57bfc14ac0d7d9bd8ce60d8e82c98a4346629060672d60ae7a955ae2da6" },
    ],
  },
  {
    id: "85aed8e8eb9341f588ca98602a30bbd2",
    version: "V24",
    title: "Write a pit-stop handover",
    method: "ai",
    status: "REFUNDED",
    amount: 100000,
    feeBps: 200,
    receipts: [
      { method: "Seal", height: 1858828, hash: "9975348bf3fbc7cd5e1ccae801ac85a5be9c0edac44872b4ed381e0e0953d1b3" },
      { method: "SubmitWork", height: 1858850, hash: "1fb9e8b0311a1d6bc6294d4d02786f296fa8522c4fea71215d7c5fd462243940" },
      { method: "RecordVerdict", height: 1858853, hash: "90146e412247c5e2c11bc1606fbe469e324b1d5eece23e46cfdb3825c1ae672c" },
    ],
  },
  {
    id: "c9290d29d5304349a18bd709e74a9262",
    version: "V1",
    title: "Original Adena payout",
    method: "ai",
    status: "SETTLED",
    amount: 100000,
    feeBps: 200,
    receipts: [
      { method: "Seal", height: 1845272, hash: "26bd27a28a78fb4a56b1ff79eea7c605f1a0adfcb28f146e6b829c9d4170dd1e" },
      { method: "SubmitWork", height: 1845281, hash: "9e29bceed3625348f792a7ae9a60a517b3d180fd5431bb33b8b5b832d7f29e51" },
      { method: "RecordVerdict", height: 1845283, hash: "0bb84b1ae092782c9b31e653ca724eac6a8033287ac26c50919cc3510dcf7727" },
    ],
  },
  ...onyxWorkflows,
];

// Funding and role changes are separate from the bounty's escrow transfers.
export const onyxOperations: OnyxReceipt[] = [
  { method: "V1 realm upload", height: 1801428, hash: "8746ed4139b7348681f0c3d37069a46ceee0a50168e78cfece5a88bb2bff41d1" },
  { method: "V24 realm upload", height: 1858612, hash: "546f36b81dc969f0c3467faa9154987afe1843cd22fec8f5ec64ef3d5bdc84a0" },
  { method: "V24 verifier and fee recipient", height: 1858702, hash: "78432deb625f0c66ff5efd6bc8ef8e0792ee4bda7ffc715d11f6720ffe3a866d" },
  { method: "V24 activation and 0.1 GNOT limit", height: 1858786, hash: "77b1b8a5133586a2342b11a56b7c9a8ccf38e94e5a83ccef366e427669bbaba6" },
  { method: "Creator funding · 0.3 GNOT", height: 1858897, hash: "99051d6f891bed475058342035f5dffe53494d5469bf4bb68a47e6bfdb8a1653" },
  { method: "Reviewer reserve · 5.02 GNOT", height: 1859513, hash: "7580e4231e910a7ea3bfe123db06034c3f4dbcc7d39f86947897797504fefaf7" },
  { method: "Reviewer access granted", height: 1859534, hash: "c701a3219308798324e468451f754a1efe9a39b1d45ada656a4727866103f3df" },
  { method: "Reviewer access revoked", height: 1859560, hash: "e679d9d8b2b16e34b2cb7cfb63a73ed8947e9f352dfe11cf5cc32f1c8d53cdf7" },
  { method: "Reserve returned · 4.838601 GNOT", height: 1859565, hash: "23c007451dd206b09dbdbaee5159dcd4f401d6846d29826676b228e2b02cb331" },
  { method: "Creator funding · 0.35 GNOT", height: 1860704, hash: "5d27fef3b8ca1fe04536bc8fc800de436c1ed4c2338c04aade88963c154a3721" },
  { method: "Reviewer reserve · 5.02 GNOT", height: 1861023, hash: "962461ff9255287c21db6d77c9fadbea3b7ff5b43eeadba12bddf88775f38d4a" },
  { method: "Reviewer access granted", height: 1861032, hash: "2cab4b0ff73fa3f6b67955c709e531c11d143c599b9fddb8302f8bbf4ca27907" },
  { method: "Reviewer access revoked", height: 1861052, hash: "ad6c03a86506bb615ce68cf359058e9dfc15d72289e174c83b75d1e0cc05274a" },
  { method: "Reserve returned · 4.989907 GNOT", height: 1861128, hash: "d3d0f9a82b3a4ea69ebbf3a8f959db26a8c829142e6d69f4a1c3a5bf3f007f3d" },
  { method: "Adena creator reserve · 0.5 test GNOT", height: 1869773, hash: "7da8dc93ac76831a41099a0ab965f224e70d3d2bf80cb9324a69708ddb49cd0a" },
  { method: "Adena creator reserve · 0.5 test GNOT", height: 1869871, hash: "54ccc39bcd09dbe93d623d70ce01aea72f1c4e901fe920786ebd80a6b2a54040" },
];

export function proofPath(record: OnyxProof) {
  return (record.version === "V24" ? "/v24/proof/" : "/proof/") + record.id;
}

export function onyxTxURL(receipt: OnyxReceipt) {
  return onyxRPC + "/tx?hash=0x" + receipt.hash;
}

// A quorum vote and proposal can share a transaction. Each milestone has
// its own Seal event, but the funding transaction is shared across stages.
export function archiveTransactions(record: OnyxProof) {
  const byHash = new Map<string, OnyxReceipt>();
  for (const row of record.receipts) {
    const previous = byHash.get(row.hash);
    if (previous) previous.method += " + " + row.method;
    else byHash.set(row.hash, { ...row });
  }
  return [...byHash.values()];
}

export function matchOnyxRecords(query: string) {
  const value = query.trim();
  const hash = transactionHash(value);
  return {
    proofs: onyxProofs.filter(p => !value || p.id === value.toLowerCase() ||
      p.workflow?.projectId === value.toLowerCase() || p.receipts.some(r => r.hash === hash)),
    operations: onyxOperations.filter(r => !value || r.hash === hash),
    hash,
  };
}
