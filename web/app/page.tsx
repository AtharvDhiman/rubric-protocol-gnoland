import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Fingerprint, Flag, LockKeyhole, ScanLine } from "lucide-react";
import { RaceGuide } from "@/components/RaceGuide";
import { SettlementMap } from "@/components/SettlementMap";
import { demoLinks } from "@/lib/public-demo";
import { gnot } from "@/lib/circuit";
import { onyxProofs, proofPath } from "@/lib/onyx-proofs";
import { transfers } from "@/lib/proof";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";
import { supportsOnyxV24 } from "@/lib/server/realm-context";

const capabilities = [
  { icon: LockKeyhole, title: "Seal the criteria", description: "Set the rules and lock the reward.", target: "/circuit?view=create" },
  { icon: Fingerprint, title: "Verify the work", description: "Inspect the evidence in the lab.", target: "/evidence" },
  { icon: Flag, title: "Settle on-chain", description: "Trace a payout or refund.", target: "/proof" },
];

export default async function Home() {
  const v24 = supportsOnyxV24();
  const links = demoLinks(v24);
  const example = onyxProofs.find(record => proofPath(record) === links.payout);
  const panel = v24 && await readPanelArchive();
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <div className="eyebrow hero-label">
              <span className="signal" /> {v24 ? "Gno.land · Onyx V24 testnet" : "Bounty escrow on Gno.land"}
            </div>
            <h1 id="hero-title">
              <span>BUILT FOR</span> <em>PROOF.</em>
            </h1>
            <p>AI-powered bounty escrow on Gno.land. Set the rules, verify the work and trace every payout.</p>
            <div className="actions">
              <Link className="button primary" href={links.circuit}>
                Browse bounties <ArrowRight size={19} />
              </Link>
              <a className="button outline hero-secondary" href="#format">
                Drive the circuit <ArrowDown size={17} />
              </a>
            </div>
          </div>
          {v24 && example && (
            <SettlementMap
              href={links.payout}
              receipts={example.receipts.map(({ method, height }) => ({ method, height }))}
              escrow={gnot(example.amount)}
              payout={gnot(transfers({ task: example, feeBps: example.feeBps }).payout)}
            />
          )}
        </div>
      </section>

      <section className="tech-strip" aria-label="How a bounty works">
        <ul className="wrap strip-inner">
          {capabilities.map(({ icon: Icon, title, description, target }) => (
            <li key={title}>
              <Link href={(v24 ? "/v24" : "") + target}>
                <span className="strip-icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <div>
                  <strong>{title}</strong>
                  <p>{description}</p>
                </div>
                <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="wrap proof-feature" aria-labelledby="proof-feature-title">
        <div className="proof-feature-copy">
          <div className="eyebrow">
            <ScanLine size={17} aria-hidden="true" /> Proof Explorer
          </div>
          <h2 id="proof-feature-title">
            THE WORK.
            <br />
            <em>THE RECEIPT.</em>
          </h2>
          <p>
            See how two Adena wallets settled {v24 ? "an Onyx V24" : "an Onyx"} bounty. Follow the sealed criteria,
            Gemini verdict and test GNOT payout in the public proof.
          </p>
          <div className="actions">
            <Link className="button outline" href={links.payout}>
              Inspect the Onyx payout <ArrowUpRight size={17} />
            </Link>
            <a className="button outline" href={links.gnoweb}>
              Open Gnoweb <ArrowUpRight size={17} />
            </a>
          </div>
        </div>
        <div className="proof-feature-art">
          <Image src="/garage-centered.webp" alt="" fill sizes="(max-width: 850px) 100vw, 60vw" />
          {panel && <Link href="/v25/proof" className="panel-archive">
            <Flag size={19} aria-hidden />
            <span><small>Onyx V25 · Testnet archive</small>Review the panel payout</span>
            <ArrowUpRight size={21} aria-hidden />
          </Link>}
        </div>
      </section>

      <RaceGuide />

      <section className="finish">
        <div className="wrap finish-inner">
          <h2>
            TAKE IT
            <br />
            <em>FOR A DRIVE.</em>
          </h2>
          <div>
            <p>Try the full bounty flow in practice mode, from sealing the criteria to reading the receipt.</p>
            <Link className="button primary" href="/demo">
              Try the guided demo <ArrowRight size={18} />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
