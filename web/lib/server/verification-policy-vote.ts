import * as z from "zod";
import {
  addressPattern, hashPattern, idPattern, matchesRubric, matchesSubmission, parseRubric,
  parseSubmission, type CircuitNetwork, type RealmConfig, type Task,
} from "../circuit";
import { quorumPolicy, type VerifierQuorum } from "../quorum";
import { chainHead, getSettings, getTask, getVerifierQuorum, network } from "./chain";
import { rpcOrigins } from "./rpc";

const digest = z.string().regex(hashPattern);
const applicationNetwork = z.object({ chainId: z.string(), realm: z.string() });
const assignment = z.object({
  id: z.string().regex(idPattern), submission: digest, rubric: digest, voteUntil: z.number().int().positive(),
});
export type Assignment = z.infer<typeof assignment>;
export const assignmentPage = z.object({
  version: z.literal(quorumPolicy).nullable(), network: applicationNetwork,
  jobs: z.array(assignment).max(8).optional(), nextCursor: z.string().regex(idPattern).nullish(),
});
const snapshot = z.object({
  network: applicationNetwork,
  task: z.object({
    id: z.string().regex(idPattern), rubricHash: digest, submissionHash: digest,
    rubric: z.unknown(), submission: z.unknown(),
  }),
});

/** Application responses only locate public evidence. They never supply signer parameters. */
export function verifierNetwork(autoVote: boolean) {
  const net = network();
  if (!process.env.RUBRIC_CHAIN_ID || !process.env.RUBRIC_RPC ||
      !/^gno\.land\/r\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/.test(net.realm))
    throw new Error("Set RUBRIC_CHAIN_ID, RUBRIC_RPC and RUBRIC_REALM for the exact application realm.");
  if (autoVote && !["dev", "onyx-1"].includes(net.chainId))
    throw new Error("Automatic voting is restricted to local development and Onyx.");
  rpcOrigins(net.chainId, net.rpc);
  return net;
}

export function checkNetwork(net: CircuitNetwork, advertised: z.infer<typeof applicationNetwork>) {
  if (advertised.chainId !== net.chainId || advertised.realm !== net.realm)
    throw new Error("The application and verifier network configuration differ.");
}

export function checkAssignment(
  id: string, wallet: string, task: Task | null, quorum: VerifierQuorum | null, config: RealmConfig,
  now: number, job?: z.infer<typeof assignment>,
) {
  if (!idPattern.test(id) || !addressPattern.test(wallet) || !task || task.id !== id ||
      task.status !== "SUBMITTED" || !task.worker || !quorum || quorum.threshold !== task.quorumThreshold ||
      quorum.referable || !quorum.members.includes(wallet) || quorum.votes.some(v => v.verifier === wallet) ||
      now >= quorum.voteUntil || [task.poster, task.worker, config.verifier, config.admin, config.feeRecipient].includes(wallet) ||
      task.teamShares?.some(share => share.wallet === wallet))
    throw new Error("This wallet has no eligible uncast vote for the current submission.");
  if (job && (job.id !== id || job.submission !== task.submissionHash || job.rubric !== task.rubricHash ||
      job.voteUntil !== quorum.voteUntil))
    throw new Error("The queued assignment differs from the current on-chain commitments.");
  return task;
}

export function checkEvidence(net: CircuitNetwork, task: Task, response: unknown) {
  const details = snapshot.parse(response);
  checkNetwork(net, details.network);
  const rubric = parseRubric(details.task.rubric);
  const submission = parseSubmission(details.task.submission);
  if (!rubric || !submission || details.task.id !== task.id || details.task.rubricHash !== task.rubricHash ||
      details.task.submissionHash !== task.submissionHash || !matchesRubric(task, rubric) || !matchesSubmission(task, submission))
    throw new Error("Publish the rubric and submission that match the on-chain commitments first.");
  return { rubric, submission };
}

export async function currentAssignment(
  net: CircuitNetwork, id: string, wallet: string, job?: z.infer<typeof assignment>,
) {
  checkNetwork(net, network());
  if (!idPattern.test(id) || !addressPattern.test(wallet)) throw new Error("Invalid verifier assignment.");
  const [task, quorum, settings, head] = await Promise.all([getTask(id), getVerifierQuorum(id), getSettings(), chainHead()]);
  if (!rpcOrigins(net.chainId, net.rpc).includes(head.rpc)) throw new Error("Unexpected RPC for verifier.");
  return { task: checkAssignment(id, wallet, task, quorum, settings, head.time, job), rpc: head.rpc };
}
