import * as z from "zod";
import { disputePurpose, disputeText, notePurpose, noteText, type CircuitNetwork, type Task } from "../circuit";
import { validateReviewHoldReason } from "../review";
import { reviewProofSchema, signDoc, signatureMatches } from "../signed-review";

export { canonicalBytes, signDoc } from "../signed-review";

const schema = z.strictObject({
  reason: z.string().max(600),
  nonce: z.string().uuid(),
  expires: z.number().int(),
  proof: reviewProofSchema,
});

export function verifiedNote(
  task: Task,
  net: CircuitNetwork,
  origin: string,
  signer: string,
  value: unknown,
  purpose: typeof notePurpose | typeof disputePurpose = notePurpose,
) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) return null;
  const { reason, nonce, expires, proof } = parsed.data;
  const time = Date.now();
  if (expires < time || expires > time + 300_000 || validateReviewHoldReason(reason) !== reason) return null;
  const data =
    purpose === disputePurpose
      ? disputeText(net.realm, task, reason, nonce, expires)
      : noteText(net.realm, task, reason, nonce, expires);
  const expected = signDoc(net.chainId, origin, signer, data, purpose);
  if (!signatureMatches(proof, expected, signer)) return null;
  return {
    nonce,
    note: { signer, reason, time, proof: JSON.stringify({ signed: expected, signature: proof.signature }) },
  };
}
