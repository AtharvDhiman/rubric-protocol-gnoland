import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, Fingerprint, Flag, LockKeyhole, ScanLine } from "lucide-react";
import { RaceGuide } from "@/components/RaceGuide";
import { SettlementMap } from "@/components/SettlementMap";
import { SettlementExamples } from "@/components/SettlementExamples";
import { demoLinks, scopedHref } from "@/lib/public-demo";
import { gnot } from "@/lib/circuit";
import { onyxProofs, onyxTxURL, proofPath, type OnyxProof } from "@/lib/onyx-proofs";
import { transfers } from "@/lib/proof";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";
import { supportsOnyxV24 } from "@/lib/server/realm-context";

const capabilities = [
  { icon: LockKeyhole, title: "Seal the criteria", description: "Set the rules and lock the reward.", target: "/circuit?view=create" },
  { icon: Fingerprint, title: "Verify the work", description: "Inspect the evidence in the lab.", target: "/evidence" },
  { icon: Flag, title: "Settle on-chain", description: "Trace a payout or refund.", target: "/proof" },
];

function describeProof(record: OnyxProof) {
  const verdict = record.receipts.find(receipt => receipt.method === "RecordVerdict");
  if (!verdict) return [];
  const { fee, refund, payout } = transfers({ task: record, feeBps: record.feeBps });
  const refunded = record.status === "REFUNDED";
  return [{
    label: refunded ? "Refund" : record.method === "human" ? "Reviewer" : "AI payout",
    title: record.title,
    version: record.version,
    href: proofPath(record),
    height: verdict.height.toLocaleString("en-US"),
    transaction: onyxTxURL(verdict),
    escrow: gnot(record.amount),
    fee: gnot(fee),
    paid: gnot(refunded ? refund : payout),
    refunded,
  }];
}

export default async function Home() {
  const v24 = supportsOnyxV24();
  const links = demoLinks(v24);
  const example = onyxProofs.find(record => proofPath(record) === links.payout);
  const examples = [
    example,
    ...(v24 ? [
      onyxProofs.find(p => p.version === "V24" && p.method === "human" && p.status === "SETTLED" && p.receipts.some(r => r.method === "RecordHold")),
      onyxProofs.find(p => p.version === "V24" && p.method === "ai" && p.status === "REFUNDED"),
    ] : []),
  ].flatMap(record => record ? describeProof(record) : []);
  const featured = examples.find(item => item.href === links.payout);
  const panel = v24 && await readPanelArchive();
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <div className="eyebrow hero-label">
              <span className="signal" /> {v24 ? `Gno.land · Mainnet + ${links.label}` : "Bounty escrow on Gno.land"}
            </div>
            <h1 id="hero-title">
              <span>BUILT FOR</span> <em>PROOF.</em>
            </h1>
            <p>AI-powered bounty escrow on Gno.land. {v24
              ? `Inspect mainnet activity or browse test bounties on ${links.label}.`
              : "Set the rules, verify the work and trace every payout."}</p>
            <div className="actions">
              {v24 && <Link className="button primary" href="/mainnet">
                View mainnet <ArrowUpRight size={19} />
              </Link>}
              <Link className={v24 ? "button outline hero-secondary" : "button primary"} href={links.circuit}>
                Browse bounties <ArrowRight size={19} />
              </Link>
              {!v24 && <a className="button outline hero-secondary" href="#format">
                Drive the circuit <ArrowDown size={17} />
              </a>}
            </div>
          </div>
          <a href="#lights-out" className="start-link" aria-label="Lights out · Launch the Formula car">
            <span className="start-lamps" aria-hidden>{[1, 2, 3, 4, 5].map(i => <i key={i} />)}</span>
            Lights out <ArrowDownRight size={15} aria-hidden />
          </a>
          {example && featured && (
            <SettlementMap
              href={links.payout}
              receipts={example.receipts.map(({ method, height }) => ({ method, height }))}
              escrow={featured.escrow}
              payout={featured.paid}
            />
          )}
        </div>
      </section>

      <section className="tech-strip" aria-label="How a bounty works">
        <ul className="wrap strip-inner">
          {capabilities.map(({ icon: Icon, title, description, target }) => (
            <li key={title}>
              <Link href={scopedHref(links.prefix, target)}>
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

      <section id="receipts" className="wrap proof-feature" aria-labelledby="proof-feature-title">
        <div className="proof-feature-copy">
          <div className="eyebrow">
            <ScanLine size={17} aria-hidden="true" /> Proof Explorer
          </div>
          <h2 id="proof-feature-title">
            THE WORK.
            <br />
            <em>THE RECEIPT.</em>
          </h2>
          <SettlementExamples examples={examples} gnoweb={links.proofRealm} />
        </div>
        <div className="proof-feature-art">
          <Image src="/garage-centered.webp" alt="" fill sizes="(max-width: 850px) 100vw, (max-width: 1200px) 80vw, 1000px" />
          {panel && <Link href="/v25/proof" className="panel-archive">
            <Flag size={19} aria-hidden />
            <span><small>Onyx V25 · Testnet archive</small>Review the panel payout</span>
            <ArrowUpRight size={21} aria-hidden />
          </Link>}
        </div>
      </section>

      <RaceGuide circuit={links.circuit} prefix={links.prefix} payout={links.payout} />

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
