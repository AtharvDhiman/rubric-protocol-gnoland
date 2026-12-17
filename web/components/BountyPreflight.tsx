"use client";

import { useState } from "react";
import { CheckCircle2, Eye, Gauge, Image as ImageIcon, Wallet } from "lucide-react";
import { bountyQuote, evidenceRoute, hasImageDigest, imageDigest, walletQuote, withImageDigest } from "../lib/bounty-preflight";
import { gnot, storageLimit, type Funds, type RealmConfig, type TaskView } from "../lib/circuit";
import styles from "./BountyPreflight.module.css";
import draft from "./BountyDraft.module.css";

type WalletProps = { funds: Funds | null; address: string; chainId?: string };

export function WalletCheck({ funds, address, send = 0, chainId }: WalletProps & { send?: number }) {
  const quote = walletQuote(funds, send, chainId);
  return (
    <div className={styles.check} aria-live="polite">
      <strong><Wallet size={16} aria-hidden="true" />Wallet check</strong>
      {!address ? <p>Connect Adena to check the available balance and gas reserve.</p>
        : !quote || !funds ? <p>Balance unavailable. Gas and funds will be checked again before signing.</p>
          : <>
            <dl className={styles.figures}>
              <div><dt>Available</dt><dd>{gnot(funds.balance)} GNOT</dd></div>
              <div><dt>Minimum balance</dt><dd>{gnot(quote.minimum)} GNOT</dd></div>
            </dl>
            {quote.shortfall > 0 && <p className={styles.warning}>You need {gnot(quote.shortfall)} more GNOT in this wallet to sign.</p>}
          </>}
      <p>Allow up to {gnot(storageLimit(send, chainId))} GNOT for storage plus {funds ? gnot(funds.fee) + " GNOT for gas" : "gas"}{send ? " and the bounty" : ""}. Check the final fee in Adena.</p>
    </div>
  );
}

export function FundingPreview({ quote, config, criteria, address, funds, challenge, chainId }: WalletProps & {
  quote: ReturnType<typeof bountyQuote>; config: RealmConfig; criteria: string[]; challenge: boolean;
}) {
  const route = evidenceRoute(criteria);
  const payment = quote.payment;
  return (
    <aside className={`${styles.preview} ${draft.funding}`} aria-label="Funding preview">
      <h3 className="eyebrow"><Gauge size={18} aria-hidden="true" /> Funding preview</h3>
      <div aria-live="polite">
        <div className={styles.payout}>
          <span>Worker receives on approval</span>
          <b>{payment ? gnot(payment.net) : "—"} <span>GNOT</span></b>
          {payment && (
            <div className={draft.split} aria-hidden="true">
              <span style={{ width: `${payment.net / payment.amount * 100}%` }} />
            </div>
          )}
        </div>
        <dl className={styles.figures}>
          <div><dt>Escrow</dt><dd>{payment ? gnot(payment.amount) + " GNOT" : "—"}</dd></div>
          <div><dt>Protocol fee · {config.feeBps / 100}%</dt><dd>{payment ? gnot(payment.fee) + " GNOT" : "—"}</dd></div>
        </dl>
        <p>Rejection returns the entire bounty to the creator.</p>
      </div>
      {payment ? <WalletCheck funds={funds} address={address} send={payment.amount} chainId={chainId} />
        : <p>Enter an amount up to {gnot(config.maxBounty)} GNOT to see the balance needed.</p>}
      <div className={styles.check}>
        <strong><Eye size={16} aria-hidden="true" />Verification</strong>
        <p>The creator funds the task. A different wallet must submit the work.</p>
        {route && <p className={route === "visual" || route === "inspection" ? styles.warning : undefined}>
          {route === "visual" ? "An independent reviewer must inspect the image. A digest alone cannot show what it contains."
            : route === "inspection" ? "An independent reviewer must inspect the external evidence."
              : route === "rules" ? "These criteria use rule-based checks. Unsupported checks can require review."
                : "AI evaluates written criteria. Unclear evidence can require independent review."}
        </p>}
        {challenge && config.challengeWindow && <p className={styles.warning}>A proposed verdict locks the bounty for at least {config.challengeWindow / 3600} hours.</p>}
      </div>
    </aside>
  );
}

export function ImageCheck({ text, add }: { text: string; add?: (value: string) => void }) {
  const [digest, setDigest] = useState("");
  const [problem, setProblem] = useState("");
  const [reading, setReading] = useState(false);
  const matches = digest && hasImageDigest(text, digest);
  const updated = digest && withImageDigest(text, digest);
  return (
    <div className={styles.check}>
      <strong><ImageIcon size={16} aria-hidden="true" />{add ? "Image evidence" : "Compare original image"}</strong>
      <p>{add ? "An independent reviewer needs to see the original. Provide a public image link or share it separately. You can add its SHA-256 digest to the text."
        : "Compare a file with the digest in the submission. Inspect the image separately before deciding."}</p>
      <label>
        <small>Local file only · PNG or JPEG up to 1 MB · No upload</small>
        <input type="file" accept=".png,.jpg,.jpeg" disabled={reading} onChange={async event => {
          const file = event.currentTarget.files?.[0];
          setDigest("");
          setProblem("");
          if (!file) return;
          setReading(true);
          try { setDigest(await imageDigest(file)); }
          catch (error) { setProblem(error instanceof Error ? error.message : "Could not read the file."); }
          finally { setReading(false); }
        }} />
      </label>
      <div aria-live="polite">
        {reading && <p>Reading locally…</p>}
        {problem && <p className={styles.warning}>{problem}</p>}
        {digest && <>
          <code>{digest}</code>
          {matches ? <p className={styles.success}><CheckCircle2 size={15} aria-hidden="true" /> Digest found in the submission text.</p>
            : !add ? <p className={styles.warning}>The submission has no matching digest.</p>
              : updated ? <button type="button" className="button outline" onClick={() => add(updated)}>Add digest to text</button>
                : <p className={styles.warning}>Shorten the submission to make space for the digest.</p>}
        </>}
      </div>
    </div>
  );
}

export function TaskGuidance({ task, address, now, config, reviewable, sealedVerifier }: {
  task: TaskView; address: string; now: number; config: RealmConfig; reviewable: boolean; sealedVerifier: boolean;
}) {
  let text = "";
  if (task.status === "OPEN" && now < task.deadline) {
    if (task.poster === address) text = "You funded this bounty. Share this page with the worker. Only a different wallet can submit.";
    else if (sealedVerifier) text = "You are a verifier for this bounty. A separate worker must submit the deliverable.";
    else if (!address) text = "Connect the worker’s Adena wallet to submit. The creator cannot submit their own work.";
  } else if (["SUBMITTED", "HELD", "DISPUTED"].includes(task.status)) {
    if (now >= task.deadline + config.grace) text = "The decision window has closed. The creator can reclaim the bounty.";
    else if (task.status === "SUBMITTED") text = !task.submission || !task.rubric
      ? "Verification needs the original criteria and work. Restore any missing text below."
      : task.quorumThreshold ? "Waiting for votes from the assigned verifiers. Escrow remains locked."
        : "Awaiting a verdict. This page refreshes automatically. Escrow stays locked during verification.";
    else if (task.status === "DISPUTED" && task.panelSize) text = "The sealed panel must resolve this dispute. Open workflow controls to see voting progress.";
    else text = reviewable ? "Your wallet can review this case. Assess each clause before signing a decision below."
      : "Escrow remains locked. An authorized independent reviewer must sign the ruling. The creator and worker cannot decide this case.";
  } else if (task.status === "SETTLED") {
    const fee = Math.floor(task.amount * config.feeBps / 10_000);
    text = `${task.teamShares ? "Team" : "Worker"} received ${gnot(task.amount - fee)} GNOT. Protocol fee was ${gnot(fee)} GNOT.`;
  } else if (task.status === "REFUNDED") text = `The creator received the full ${gnot(task.amount)} GNOT bounty back.`;
  return text ? <p className={styles.hint} role="status">{text}</p> : null;
}
