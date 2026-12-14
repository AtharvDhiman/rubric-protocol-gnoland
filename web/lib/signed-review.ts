import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { base64, bech32 } from "@scure/base";
import * as z from "zod";
import {
  addressPattern,
  disputePurpose,
  disputeText,
  notePurpose,
  noteText,
  type CircuitNetwork,
  type Task,
} from "./circuit";
import { stableStringify } from "./hash";
import { validateReviewHoldReason } from "./review";

export const sessionPurpose = "rubric.wallet.session.v1";

const signatureProofSchema = z.strictObject({
  signed: z.strictObject({
    chain_id: z.string().max(35),
    account_number: z.literal("0"),
    sequence: z.literal("0"),
    fee: z.strictObject({ amount: z.tuple([]), gas: z.literal("0") }),
    memo: z.literal(""),
    msgs: z.tuple([
      z.strictObject({
        type: z.literal("sign/MsgSignData"),
        value: z.strictObject({
          signer: z.string().regex(addressPattern),
          data: z.string().max(1500),
          origin: z.string().max(250),
          purpose: z.enum([notePurpose, disputePurpose, sessionPurpose]),
        }),
      }),
    ]),
  }),
  signature: z.strictObject({
    pubKey: z.strictObject({ typeUrl: z.literal("/tm.PubKeySecp256k1"), value: z.string().length(44).base64() }),
    signature: z.string().length(88).base64(),
  }),
});

export const reviewProofSchema = signatureProofSchema.refine(({ signed }) =>
  signed.msgs[0].value.purpose !== sessionPurpose
);
export const sessionProofSchema = signatureProofSchema.refine(({ signed }) =>
  signed.msgs[0].value.purpose === sessionPurpose
);

export const archivedReviewSchema = z.object({
  kind: z.enum(["note", "dispute"]),
  signer: z.string().regex(addressPattern),
  reason: z.string().min(1).max(600),
  time: z.number().int().positive(),
  proof: z.string().max(5000),
});

export type ArchivedReview = z.infer<typeof archivedReviewSchema>;
export type ReviewProof = z.infer<typeof reviewProofSchema>;
type Purpose = z.infer<typeof signatureProofSchema>["signed"]["msgs"][0]["value"]["purpose"];

export function signDoc(
  chainId: string,
  origin: string,
  signer: string,
  data: string,
  purpose: Purpose = notePurpose,
) {
  return {
    chain_id: chainId,
    account_number: "0",
    sequence: "0",
    fee: { amount: [], gas: "0" },
    memo: "",
    msgs: [{ type: "sign/MsgSignData", value: { signer, data, origin, purpose } }],
  };
}

export function canonicalBytes(doc: unknown) {
  return new TextEncoder().encode(
    stableStringify(doc).replace(/[<>&]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")),
  );
}

export function signatureMatches(proof: ReviewProof, expected: ReturnType<typeof signDoc>, signer: string) {
  if (stableStringify(proof.signed) !== stableStringify(expected)) return false;
  try {
    const pub = base64.decode(proof.signature.pubKey.value);
    const signature = base64.decode(proof.signature.signature);
    return (
      pub.length === 33 &&
      signature.length === 64 &&
      bech32.encode("g", bech32.toWords(ripemd160(sha256(pub)))) === signer &&
      secp256k1.verify(signature, canonicalBytes(expected), pub, { lowS: true })
    );
  } catch {
    return false;
  }
}

export function verifyArchivedReview(record: ArchivedReview, task: Task, net: CircuitNetwork) {
  if (!task.submissionHash || !task.holdHash || validateReviewHoldReason(record.reason) !== record.reason)
    return null;
  const party = [task.poster, task.worker].includes(record.signer);
  if (party !== (record.kind === "dispute")) return null;
  try {
    const proof = reviewProofSchema.parse(JSON.parse(record.proof));
    const message = proof.signed.msgs[0].value;
    const stamp = / \| Nonce ([0-9a-f-]{36}) \| Expires (\d{1,15})$/i.exec(message.data);
    const url = new URL(message.origin);
    if (
      !stamp ||
      !z.uuid().safeParse(stamp[1]).success ||
      !["http:", "https:"].includes(url.protocol) ||
      url.origin !== message.origin
    )
      return null;
    const [, nonce, expiration] = stamp;
    const expires = Number(expiration);
    if (expires < record.time || expires > record.time + 300_000) return null;
    const purpose = record.kind === "note" ? notePurpose : disputePurpose;
    const buildText = record.kind === "note" ? noteText : disputeText;
    const data = buildText(net.realm, task, record.reason, nonce, expires);
    return signatureMatches(
      proof,
      signDoc(net.chainId, message.origin, record.signer, data, purpose),
      record.signer,
    )
      ? { origin: message.origin, nonce }
      : null;
  } catch {
    return null;
  }
}
