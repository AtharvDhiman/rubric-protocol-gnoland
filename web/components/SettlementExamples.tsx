"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

type Example = {
  label: string;
  title: string;
  version: string;
  href: string;
  height: string;
  transaction: string;
  escrow: string;
  fee: string;
  paid: string;
  refunded: boolean;
};

export function SettlementExamples({ examples, gnoweb }: { examples: Example[]; gnoweb: string }) {
  const [selected, setSelected] = useState("");
  const record = examples.find(item => item.href === selected) ?? examples[0];
  if (!record) return <a className="button outline" href={gnoweb}>Open Gnoweb <ArrowUpRight size={17} aria-hidden /></a>;
  return (
    <>
      {examples.length > 1 && (
        <div className="receipt-options" role="group" aria-label="Compare Onyx settlements">
          {examples.map(item => (
            <button key={item.href} aria-pressed={item.href === record.href} onClick={() => setSelected(item.href)}>
              {item.label}
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite" aria-atomic="true">
        <strong className="receipt-title">{record.title}</strong>
        <a className="verdict-block" href={record.transaction} target="_blank" rel="noopener noreferrer">
          Onyx {record.version} · Block {record.height} <ArrowUpRight size={14} aria-hidden />
        </a>
        <dl className="payout-split" aria-label="Settlement in test GNOT">
          <div><dt>Escrow</dt><dd>{record.escrow}</dd></div>
          <div><dt>Fee</dt><dd>{record.fee}</dd></div>
          <div><dt>{record.refunded ? "Returned" : "Worker"}</dt><dd>{record.paid} <span>test GNOT</span></dd></div>
        </dl>
      </div>
      <div className="actions">
        <Link className="button outline" href={record.href}>
          Inspect the Onyx {record.refunded ? "refund" : "payout"} <ArrowUpRight size={17} aria-hidden />
        </Link>
        <a className="button outline" href={gnoweb}>
          Open Gnoweb <ArrowUpRight size={17} aria-hidden />
        </a>
      </div>
    </>
  );
}
