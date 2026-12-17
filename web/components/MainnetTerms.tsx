import { gnot, matchesRubric, requiredFunds, storageLimit, type Funds, type RealmConfig, type Receipt, type TaskView } from "@/lib/circuit";
import { mainnetReviewError, standardBounty, validReviewArgs } from "@/lib/mainnet-review";
import { mainnetNetwork } from "@/lib/realm-paths";
import styles from "./BountyPreflight.module.css";

export { standardBounty };

type MainnetCall = { method: string; signer: string; args: string[]; amount: number };
type Context = { config: RealmConfig | null; serverTime: number; ready: boolean; reviewer?: boolean;
  receipts?: Receipt[]; projectMilestone?: boolean };

// Repeat these checks while the review dialog is open. A new block can
// close a submission window or settle an escrow before the wallet opens.
export function mainnetCallError(call: MainnetCall, state: Context | undefined, task: TaskView | null) {
  if (!state?.ready || !state.config || !Number.isFinite(state.serverTime))
    return "Refresh mainnet state before signing.";
  const { config, serverTime } = state;
  const { method, signer, args, amount } = call;
  if (method === "Seal") {
    if (config.paused || amount <= 0 || amount > config.maxBounty || Number(args[3]) !== amount)
      return "The deposit is outside the current mainnet terms.";
    if (!(Number(args[2]) > serverTime && Number(args[2]) <= serverTime + 30 * 86400))
      return "Choose a new work deadline within the next 30 days.";
    if (signer === config.verifier) return "The verifier cannot fund a bounty it would need to assess.";
    return;
  }
  if (!task || task.id !== args[0] || amount !== 0 || !standardBounty(task) || state.projectMilestone)
    return "Only standard mainnet bounties are supported here.";
  if (method === "RecordVerdict") {
    if (!validReviewArgs(args) || args[1] !== task.submissionHash)
      return "Refresh the held submission before reviewing it.";
    return mainnetReviewError(task, signer, state);
  }
  if (method === "SubmitWork") {
    if (!matchesRubric(task, task.rubric)) return "Restore the original criteria before submitting work.";
    if (task.status !== "OPEN" || serverTime >= task.deadline)
      return "This bounty is no longer accepting work.";
    if (signer === task.poster || signer === config.verifier || task.poster === config.verifier)
      return "The creator, worker and verifier must use separate wallets.";
    return;
  }
  if (method === "Reclaim" && signer === task.poster &&
      (task.status === "OPEN" && serverTime >= task.deadline ||
        ["SUBMITTED", "HELD"].includes(task.status) && serverTime >= task.deadline + config.grace))
    return;
  return "This transaction is unavailable for this mainnet bounty.";
}

function localTime(seconds: number) {
  const date = new Date(seconds * 1000);
  return <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, {
    dateStyle: "medium", timeStyle: "long",
  })}</time>;
}

export function MainnetTerms({ config, deadline, attempts }: {
  config: RealmConfig; deadline?: number; attempts?: number;
}) {
  const dated = deadline !== undefined && Number.isFinite(deadline) && Math.abs(deadline + config.grace) < 8.64e12;
  return (
    <div className={styles.check}>
      <strong>Standard mainnet escrow</strong>
      <p>Approval releases the reward minus {config.feeBps / 100}% immediately. Rejection refunds the bounty.
        {" "}There is no challenge window or panel vote.</p>
      <p className={styles.warning}>Visual, external or unclear evidence can require independent review.
        {" "}Review and payout are not guaranteed.</p>
      <p>Shared verification attempts left · <b>{Number.isSafeInteger(attempts) ? attempts : "Unknown"}</b>.
        {" "}Funding does not reserve a check. The verifier needs a fee budget when it processes the submission.</p>
      <p>Only the creator can reclaim an unpaid bounty. With no submission, reclaim opens
        {" "}{dated ? <>at the deadline on {localTime(deadline)}</> : "at the work deadline"}.
        {" "}For unresolved work, it opens {config.grace / 86400} days later{dated && <> on {localTime(deadline + config.grace)}</>}.
        {" "}Reclaim requires a separate wallet transaction.</p>
    </div>
  );
}

export function MainnetCosts({ method, funds, amount, bounty, config, approved }: {
  method: string; funds: Funds; amount: number; bounty: number; config: RealmConfig; approved?: boolean;
}) {
  const fee = Math.floor(bounty * config.feeBps / 10_000);
  const review = method === "RecordVerdict";
  return (
    <div className={styles.check}>
      <strong>{review ? approved ? "Release escrow" : "Refund escrow" :
        method === "Seal" ? "Fund escrow" : method === "SubmitWork" ? "Publish work" : "Reclaim expired escrow"}</strong>
      <dl className={styles.figures}>
        <div><dt>Send to escrow</dt><dd>{gnot(amount)} GNOT</dd></div>
        {method === "Reclaim" || (review && !approved) ? <div><dt>Return to creator</dt><dd>{gnot(bounty)} GNOT</dd></div> : <>
          <div><dt>Worker on approval</dt><dd>{gnot(bounty - fee)} GNOT</dd></div>
          <div><dt>Fee on approval</dt><dd>{gnot(fee)} GNOT</dd></div>
        </>}
        <div><dt>Maximum storage deposit</dt><dd>{gnot(storageLimit(amount, mainnetNetwork.chainId))} GNOT</dd></div>
        <div><dt>Gas reserve</dt><dd>{gnot(funds.fee)} GNOT</dd></div>
        <div><dt>Required balance</dt><dd>{gnot(requiredFunds(funds, amount, mainnetNetwork.chainId))} GNOT</dd></div>
      </dl>
      <p className={styles.warning}>This transaction uses real GNOT. Gas can be charged even if execution fails.
        {" "}Check the final fee in Adena. Storage and gas can exceed the bounty.</p>
    </div>
  );
}
