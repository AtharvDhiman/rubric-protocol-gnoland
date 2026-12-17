import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Flag } from "lucide-react";
import { realm, chain } from "@/lib/mainnet-deployment.mjs";
import { MainnetDashboard } from "./MainnetDashboard";
import styles from "./mainnet.module.css";

export const metadata = {
  title: "Mainnet / Rubric Proof Circuit",
  description: "Browse Gno.land mainnet bounties, track real GNOT escrow and verify transaction receipts.",
};

export default function MainnetPage() {
  return (
    <div className={styles.page}>
      <div className={styles.banner}>
        <div className={`wrap ${styles.intro}`}>
          <div>
            <div className="eyebrow"><Flag size={17} aria-hidden /> Real GNOT · {chain}</div>
            <h1>Main<em>net</em></h1>
            <p>Track escrow and payouts directly on Gno.land.</p>
            <div className={styles.actions}>
              <Link className="button primary" href="/mainnet/circuit">
                Open mainnet circuit <ArrowRight size={16} aria-hidden />
              </Link>
              <Link href="/mainnet/workflows">Workflow Garage <ArrowRight size={16} aria-hidden /></Link>
              <a href={`https://${realm}`} target="_blank" rel="noopener noreferrer">
                Open realm <ArrowUpRight size={16} aria-hidden />
              </a>
            </div>
          </div>
          <Image src="/formula-07.webp" width={1774} height={887} sizes="(max-width: 680px) 88vw, 45vw"
            alt="" className={styles.car} preload />
        </div>
      </div>
      <MainnetDashboard />
    </div>
  );
}
