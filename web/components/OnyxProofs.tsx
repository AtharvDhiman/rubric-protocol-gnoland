import Link from "next/link";
import { ArrowUpRight, ChevronDown, ExternalLink, Flag } from "lucide-react";
import { gnot } from "@/lib/circuit";
import { archiveTransactions, onyxTxURL, proofPath, type OnyxProof, type OnyxReceipt } from "@/lib/onyx-proofs";
import { transfers } from "@/lib/proof";
import styles from "./OnyxProofs.module.css";

function Receipts({ rows, match }: { rows: OnyxReceipt[]; match?: string }) {
  return (
    <ol className={styles.receipts}>
      {rows.map(row => (
        <li key={row.hash} data-match={row.hash === match}>
          <a href={onyxTxURL(row)} target="_blank" rel="noopener noreferrer">
            <span>{row.method}</span>
            <span>Block {row.height.toLocaleString("en-US")} <ExternalLink size={13} aria-hidden="true" /></span>
            <code>{row.hash}</code>
          </a>
        </li>
      ))}
    </ol>
  );
}

function Settlement({ record, match }: { record: OnyxProof; match?: string }) {
  const { payout, fee, refund } = transfers({ task: record, feeBps: record.feeBps });
  const result = refund ? "Refunded" : "Paid";
  const transactions = archiveTransactions(record);
  const settlement = transactions[transactions.length - 1];
  const transactionLabel = record.method === "cancel" ? "Cancellation" : "Verdict";
  const route = record.workflow?.route ??
    (record.method === "human" ? "Hold → Reviewer approval" : refund ? "Gemini rejection" : "Gemini approval");
  return (
    <article className={styles.entry} data-result={record.status}>
      <div className={styles.summary}>
        <div className={styles.work}>
          <span>{record.version} <b> / </b> {route}</span>
          <h3>{record.title}</h3>
        </div>
        <div className={styles.amount}>
          <strong>{gnot(payout || refund)} GNOT {result.toLowerCase()}</strong>
          <span>{refund ? "Full refund to creator" : gnot(fee) + " GNOT protocol fee"}</span>
          {record.workflow?.shares && <span>{record.workflow.shares.map(share => gnot(share.amount)).join(" + ")} GNOT</span>}
        </div>
        <a className={styles.verdict} href={onyxTxURL(settlement)} target="_blank" rel="noopener noreferrer"
          aria-label={record.title + " · " + transactionLabel + " transaction at block " + settlement.height}>
          Block {settlement.height.toLocaleString("en-US")} <ExternalLink size={13} aria-hidden="true" />
        </a>
        <Link className={styles.openProof} href={proofPath(record)} prefetch={false}
          aria-label={"Open proof for " + record.title}>
          Open proof <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <details className={styles.trail} open={match ? true : undefined}>
        <summary>
          <ChevronDown size={14} aria-hidden="true" /> {transactions.length} receipts
          <code>{record.id}</code>
        </summary>
        {record.reviewNote && <p>{record.reviewNote}</p>}
        {record.workflow?.projectId && <p>Both stages share one funding transaction. Each has its own payout.
          {" "}Project <code>{record.workflow.projectId}</code></p>}
        {record.workflow?.shares?.map(({ wallet, amount }) =>
          <p key={wallet}>{amount.toLocaleString("en-US")} ugnot → <code>{wallet}</code></p>)}
        {record.workflow?.shares && <p>{fee.toLocaleString("en-US")} ugnot → Protocol fee</p>}
        <Receipts rows={transactions} match={match} />
      </details>
    </article>
  );
}

type Props = { proofs: OnyxProof[]; operations: OnyxReceipt[]; hash?: string };

export function OnyxProofs({ proofs, operations, hash }: Props) {
  if (!proofs.length && !operations.length) return null;
  return (
    <section className={styles.board} id="onyx" aria-labelledby="onyx-title">
      <div className={styles.heading}>
        <h2 id="onyx-title"><Flag size={21} aria-hidden="true" /> Onyx testnet proofs</h2>
        <span>onyx-1 · Test GNOT</span>
      </div>
      {proofs.map(record => <Settlement key={record.id} record={record} match={hash} />)}
      {operations.length > 0 && (
        <details className={styles.ops} open={hash ? true : undefined}>
          <summary><ChevronDown size={16} aria-hidden="true" /> Deployment, funding and reviewer access
            <span>{operations.length} {operations.length === 1 ? "receipt" : "receipts"}</span>
          </summary>
          <p>These transactions cover the two realm uploads, configuration and QA wallets. Bounty payouts appear in their own records.</p>
          <Receipts rows={operations} match={hash} />
        </details>
      )}
    </section>
  );
}
