import type { RealmConfig, TaskView } from "@/lib/circuit";
import type { ReviewDecision } from "@/lib/review";
import styles from "./BountyPreflight.module.css";

export function MainnetReview({ task, config, reason }: {
  task: TaskView; config: RealmConfig; reason?: string;
}) {
  const cutoff = new Date((task.deadline + config.grace) * 1000);
  return (
    <section className="panel detail" aria-label="Mainnet reviewer access">
      <div className="eyebrow">Mainnet · Independent decision</div>
      <h3>{reason ? "Review access" : "Ready for your review"}</h3>
      <p>Review closes <time dateTime={cutoff.toISOString()}>{cutoff.toLocaleString()}</time>.</p>
      {reason ? <p className={styles.warning}>{reason}</p> : <>
        <p>Compare each requirement with the submitted work. Your reasons and summary will be public.</p>
        <p>Passing every requirement pays the worker. A single failure refunds the creator.
          {" "}If you need more evidence, leave the bounty on hold without signing.</p>
        <p className={styles.warning}>Your Adena wallet covers gas and storage. Manual review uses no AI attempts.</p>
      </>}
    </section>
  );
}

export function MainnetDecision({ task, config, decision, approved }: {
  task: TaskView; config: RealmConfig; decision: ReviewDecision; approved: boolean;
}) {
  return (
    <section className={styles.check} aria-label="Public findings">
      <strong>{approved ? "Approve and pay" : "Reject and refund"}</strong>
      <ol>{decision.clauses.map(clause => (
        <li key={clause.index}>
          <b>{clause.passed ? "Pass" : "Fail"}</b> · {task.rubric?.clauses[clause.index]}
          <p>{clause.reason}</p>
        </li>
      ))}</ol>
      <p>{decision.summary}</p>
      {approved ? <>
        <p>Worker <code>{task.worker}</code></p>
        {Math.floor(task.amount * config.feeBps / 10_000) > 0 && <p>Fee recipient <code>{config.feeRecipient}</code></p>}
      </> : <p>Refund recipient <code>{task.poster}</code></p>}
      <p className={styles.warning}>This decision settles the bounty immediately. There is no appeal period.</p>
    </section>
  );
}
