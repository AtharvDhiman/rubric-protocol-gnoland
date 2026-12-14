import * as z from "zod";
import { addressPattern, hashPattern, idPattern } from "@/lib/circuit";
import { hashVerdictHex } from "@/lib/hash";
import { validateAssessment, verifierAssessmentSchema } from "@/lib/quorum";
import { readBoundedJson } from "@/lib/server/bounded-json";
import { chainTime, getQuorumVerifier, getTask, getVerifierQuorum, network, quorumVersion, scope } from "@/lib/server/chain";
import { mutationError, throttle } from "@/lib/server/request-policy";
import { capture } from "@/lib/server/receipts";
import { readEvidence, saveEvidence, taskPage, withDbTransaction } from "@/lib/server/storage";
import { warmTaskIndex } from "@/lib/server/task-index";

export const runtime = "nodejs";
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const saveInput = z.strictObject({ assessment: verifierAssessmentSchema, tx: z.string().regex(hashPattern).optional() });

export async function GET(request: Request) {
  if (throttle(request, "quorum-read", 45)) return reply({ error: "Quorum queries are rate limited." }, 429);
  const query = new URL(request.url).searchParams;
  const id = query.get("id"), wallet = query.get("wallet");
  const jobs = query.get("jobs"), cursor = query.get("cursor");
  if (id !== null && !idPattern.test(id) || wallet !== null && !addressPattern.test(wallet) || id && wallet ||
    jobs !== null && (jobs !== "1" || !wallet) || cursor !== null && (jobs !== "1" || !idPattern.test(cursor)))
    return reply({ error: "Use one valid bounty or verifier address." }, 400);
  try {
    const version = await quorumVersion();
    const net = network();
    if (!version) return reply({ version, network: net });
    if (wallet && jobs === "1") {
      await warmTaskIndex();
      const [page, now] = await Promise.all([
        taskPage(scope(), { status: "SUBMITTED", quorumOnly: true, limit: 8, cursor: cursor ?? undefined }),
        chainTime(),
      ]);
      const assigned = (await Promise.all(page.tasks.map(async candidate => {
        const [task, quorum] = await Promise.all([getTask(candidate.id), getVerifierQuorum(candidate.id)]);
        if (task?.status !== "SUBMITTED" || !quorum || now >= quorum.voteUntil || quorum.referable ||
          !quorum.members.includes(wallet) || quorum.votes.some(vote => vote.verifier === wallet)) return null;
        return { id: task.id, submission: task.submissionHash, rubric: task.rubricHash, voteUntil: quorum.voteUntil };
      }))).filter(job => job !== null);
      return reply({ version, network: net, jobs: assigned, nextCursor: page.nextCursor });
    }
    if (wallet) return reply({ version, network: net, profile: await getQuorumVerifier(wallet) });
    const quorum = id ? await getVerifierQuorum(id) : null;
    const reports = await Promise.all((quorum?.votes ?? []).map(async vote => ({
      ...vote, assessment: await readEvidence(scope(), id!, "verdict", vote.evidence),
    })));
    return reply({ version, network: net, quorum, reports });
  } catch {
    return reply({ error: "Verifier state is unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  const denied = mutationError(request);
  if (denied) return reply({ error: "Use a same-site JSON request." }, denied);
  if (throttle(request, "quorum-report", 12)) return reply({ error: "Report publishing is rate limited." }, 429);
  const body = await readBoundedJson(request, 24_000);
  if (!body.ok) return reply({ error: "Invalid verdict report." }, body.status);
  const parsed = saveInput.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Invalid verdict report." }, 400);
  try {
    const { assessment, tx } = parsed.data;
    const { chainId, realm } = network();
    const task = await getTask(assessment.bounty);
    const quorum = task?.quorumThreshold ? await getVerifierQuorum(task.id) : null;
    if (!task || !quorum || !validateAssessment(assessment, {
      chainId, realm, bounty: task.id, rubric: task.rubricHash, submission: task.submissionHash,
    }, quorum)) return reply({ error: "The assessment does not match a confirmed verifier vote." }, 409);
    const digest = hashVerdictHex(assessment);
    const receiptIndexed = tx ? await capture(task, tx).catch(() => false) : undefined;
    const key = scope();
    await withDbTransaction(async db => {
      await saveEvidence(key, task.id, "verdict", digest, assessment, db.run);
      const now = Date.now();
      await db.run(
        `UPDATE verifier_jobs SET status='completed', report_digest=?, lease_token=NULL, lease_until=NULL,
           tx_hash=(SELECT hash FROM revision_receipts WHERE scope=? AND task=? AND signer=?
             AND method='CastVerifierVote' AND commitment=? LIMIT 1),
           error_detail='', completed_at=COALESCE(completed_at,?), updated_at=?
         WHERE scope=? AND task=? AND verifier=?`,
        digest, key, task.id, assessment.verifier, digest, now, now, key, task.id, assessment.verifier,
      );
    });
    return reply({ digest, receiptIndexed });
  } catch {
    return reply({ error: "Verdict evidence storage is unavailable." }, 503);
  }
}
