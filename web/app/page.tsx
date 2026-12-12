import Link from "next/link";
import { ArrowDown, ArrowRight, Flag, LockKeyhole, MoveUpRight } from "lucide-react";
import { RaceGuide } from "@/components/RaceGuide";

export default function Home() {
  return <>
    <section className="hero" aria-labelledby="hero-title">
      <div className="wrap hero-inner">
        <div className="hero-copy">
          <div className="eyebrow"><span className="signal" /> RUBRIC PROTOCOL <span className="divider">/</span> GNO.LAND</div>
          <h1 id="hero-title">BUILT FOR<br/><em>PROOF.</em></h1>
          <p>Seal the criteria. Lock the bounty. Take work from a promise to a verifiable payment.</p>
          <div className="actions"><Link className="button primary" href="/circuit">Enter the circuit <ArrowRight size={19}/></Link><a className="button ghost" href="#format">Drive the circuit <ArrowDown size={16}/></a></div>
        </div>
        <div className="hero-track"><span className="checkers" /> PROOF CIRCUIT <span className="divider">/</span> STARTING GRID</div>
      </div>
    </section>
    <div className="tech-strip"><div className="wrap strip-inner"><span><LockKeyhole size={16} /> SEALED CRITERIA</span><span><Flag size={16} /> AUTHORIZED VERDICTS</span><span><MoveUpRight size={16} /> ON-CHAIN GNOT SETTLEMENT</span></div></div>
    <RaceGuide />
    <section className="finish"><div className="wrap finish-inner">
      <div><span className="eyebrow">FINISH LINE</span><h2>PROOF HAS A<br/><em>FINISH LINE.</em></h2></div>
      <div><p>Inspect the sealed criteria, the work submission, and the verdict behind every payment.</p><Link className="button primary" href="/circuit">Browse the grid <ArrowRight size={18}/></Link></div>
    </div></section>
  </>;
}
