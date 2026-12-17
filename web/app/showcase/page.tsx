import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Film } from "./Film";
import styles from "./showcase.module.css";

export const metadata = {
  title: "Proof Circuit in action / Rubric Protocol",
  description: "Watch a GNOT bounty move from a signed brief to a verified payout on Gno.land.",
};

const proofs = [
  ["Mainnet", "Escrow to payout", "/mainnet/proof/702d950439034efc8ab51faa09479b03"],
  ["Onyx V25", "The radio brief", "/v25/proof/6d8f3be8458c463e87a318e2d11e3d96"],
  ["Onyx V24", "Missing evidence", "/v24/proof/c71da121c4964185aec5e8afa42cea84"],
  ["Onyx V25", "Panel vote", "/v25/proof/b72bec1d95ccd352981d48041568cbb5"],
] as const;

export default function Showcase() {
  return <article className={styles.page}>
    <div className="wrap">
      <div className="eyebrow">Rubric Protocol / Race replay</div>
      <h1>Proof Circuit <em>in action</em></h1>
      <p>Follow a race engineer’s brief through escrow, evidence checks and payment. Then inspect a separate bounty paid on mainnet.</p>
      <Film />
      <h2>Check the receipts</h2>
      <nav aria-label="Proofs in this film" className={styles.proofs}>
        {proofs.map(([name, label, path]) => <Link href={path} key={path} prefetch={false}>
          <small>{name}</small>
          <strong>{label} <ArrowUpRight size={17} aria-hidden /></strong>
        </Link>)}
      </nav>
      <p>The demonstrations used project accounts. In the mainnet test, the worker and fee recipient shared a wallet.
        {" "}The contract credited 980 µGNOT for the work and 20 µGNOT for the fee. Gas and storage were separate.</p>
      <div className={styles.more}>
        <Link className="button primary" href="/demo" prefetch={false}>Try the guided demo</Link>
        <a href="/showcase/transcript.txt">Transcript</a>
        <a href="/showcase/credits.txt">Sources and credits</a>
        <a href="/showcase/proof-circuit.mp4?v=a679b5e8" download>Download MP4 · 42 MB</a>
      </div>
    </div>
  </article>;
}
