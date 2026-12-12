import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bech32 } from "@scure/base";
import * as z from "zod";
import { disputePurpose, disputeText, notePurpose, noteText, type CircuitNetwork, type Task } from "../circuit";
import { stableStringify } from "../hash";
import { validateReviewHoldReason } from "../review";

const schema = z.strictObject({
  reason: z.string().max(600),
  nonce: z.string().uuid(),
  expires: z.number().int(),
  proof: z.strictObject({
    signed: z.unknown(),
    signature: z.strictObject({
      pubKey: z.strictObject({ typeUrl: z.literal("/tm.PubKeySecp256k1"), value: z.string().length(44).base64() }),
      signature: z.string().length(88).base64(),
    }),
  }),
});

export function signDoc(chainId: string, origin: string, signer: string, data: string, purpose = notePurpose) {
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
  return Buffer.from(
    stableStringify(doc).replace(/[<>&]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")),
  );
}

export function verifiedNote(task: Task, net: CircuitNetwork, origin: string, signer: string, value: unknown, purpose = notePurpose) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) return null;
  const { reason, nonce, expires, proof } = parsed.data;
  const time = Date.now();
  if (expires < time || expires > time + 300_000 || validateReviewHoldReason(reason) !== reason) return null;
  const data = purpose === disputePurpose ? disputeText(net.realm,task,reason,nonce,expires) : noteText(net.realm,task,reason,nonce,expires);
  const expected = signDoc(net.chainId, origin, signer, data, purpose);
  if (stableStringify(proof.signed) !== stableStringify(expected)) return null;
  const pub = Buffer.from(proof.signature.pubKey.value, "base64");
  const signature = Buffer.from(proof.signature.signature, "base64");
  if (
    pub.length !== 33 ||
    signature.length !== 64 ||
    bech32.encode("g", bech32.toWords(ripemd160(sha256(pub)))) !== signer
  )
    return null;
  try {
    if (!secp256k1.verify(signature, canonicalBytes(expected), pub, { lowS: true })) return null;
  } catch {
    return null;
  }
  return {
    nonce,
    note: { signer, reason, time, proof: JSON.stringify({ signed: expected, signature: proof.signature }) },
  };
}
