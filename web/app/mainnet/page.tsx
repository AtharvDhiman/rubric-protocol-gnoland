import Image from "next/image";
import { ArrowUpRight, Eye } from "lucide-react";
import { realm, chain } from "@/lib/mainnet-deployment.mjs";
import { MainnetDashboard } from "./MainnetDashboard";
import styles from "./mainnet.module.css";

export const metadata = {
  title: "Mainnet / Rubric Proof Circuit",
  description: "Read Gno.land mainnet bounty activity, escrow totals and verified deployment receipts.",
};

export default function MainnetPage() {
  return (
    <div className={styles.page}>
      <div className={styles.banner}>
        <div className={`wrap ${styles.intro}`}>
          <div>
            <div className="eyebrow"><Eye size={17} aria-hidden /> Read only · {chain}</div>
            <h1>Main<em>net</em></h1>
            <p>Follow escrow and payouts directly on Gno.land.</p>
            <a href={`https://${realm}`} target="_blank" rel="noopener noreferrer">
              Open realm <ArrowUpRight size={16} aria-hidden />
            </a>
          </div>
          <Image src="/formula-07.webp" width={1774} height={887} sizes="(max-width: 680px) 88vw, 45vw"
            alt="" className={styles.car} preload />
        </div>
      </div>
      <MainnetDashboard />
    </div>
  );
}
