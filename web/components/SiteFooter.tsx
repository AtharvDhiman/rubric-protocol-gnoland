"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { navigationPrefix, publicRepository } from "@/lib/public-demo";

const groups = [
  { title: "Garage", links: [["Agent Garage", "/garage"], ["Team Garage", "/teams"], ["Workflow Garage", "/workflows"]] },
  { title: "Verification", links: [["Evidence Lab", "/evidence"], ["Verifiers", "/verifiers"], ["Safety Car", "/safety-car"]] },
  { title: "Circuit", links: [["Pit Wall", "/pit-wall"], ["Podium", "/podium"], ["Developer Hub", "/developers"]] },
];
const mainnetGroups = [
  { title: "Escrow", links: [["Bounties", "/circuit"], ["Workflow Garage", "/workflows"]] },
  { title: "Verification", links: [["Reviewer queue", "/circuit?view=review"], ["Proof Explorer", "/proof"]] },
  { title: "Contract", links: [["Settings", "#settings"], ["Deployment receipts", "#receipts"]] },
];

export function SiteFooter({ defaultV24 }: { defaultV24: boolean }) {
  const prefix = navigationPrefix(usePathname(), defaultV24);
  return (
    <footer className="site-footer">
      <div className="wrap footer">
        <div className="footer-brand">
          <Link href="/" className="wordmark">
            <Image src="/proof-circuit-logo.png" alt="" width={35} height={35} /> RUBRIC
          </Link>
          <p>Proof Circuit · Gno.land escrow</p>
          <Link href="/showcase">Watch the film <ArrowUpRight size={15} aria-hidden /></Link>
          <Link href="/mainnet">Mainnet overview <ArrowUpRight size={15} aria-hidden /></Link>
          <a href={publicRepository}>GitHub repository <ArrowUpRight size={15} aria-hidden /></a>
        </div>
        {(prefix === "/mainnet" ? mainnetGroups : groups).map(({ title, links }) => (
          <div key={title}>
            <strong>{title}</strong>
            {links.map(([name, path]) => <Link key={path} href={prefix + path}>{name}</Link>)}
          </div>
        ))}
      </div>
    </footer>
  );
}
