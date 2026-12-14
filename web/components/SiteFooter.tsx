"use client";

import Image from "next/image";
import Link from "next/link";
import { publicRepository } from "@/lib/public-demo";
import { useRealmPaths } from "@/lib/use-realm-paths";

export function SiteFooter() {
  const { prefix } = useRealmPaths();
  return (
    <footer className="site-footer">
      <div className="wrap footer">
        <Link href="/" className="wordmark">
          <Image src="/proof-circuit-logo.png" alt="" width={30} height={30} /> RUBRIC
        </Link>
        <span>Proof Circuit · Gno.land escrow</span>
        <Link href={prefix + "/garage"}>Agent Garage</Link>
        <Link href={prefix + "/teams"}>Team Garage</Link>
        <Link href={prefix + "/evidence"}>Evidence Lab</Link>
        <Link href={prefix + "/workflows"}>Workflow Garage</Link>
        <Link href={prefix + "/pit-wall"}>Pit Wall</Link>
        <Link href={prefix + "/verifiers"}>Verifiers</Link>
        <Link href={prefix + "/safety-car"}>Safety Car</Link>
        <Link href={prefix + "/podium"}>Podium</Link>
        <Link href={prefix + "/developers"}>Developer Hub</Link>
        <a href={publicRepository}>GitHub repository ↗</a>
      </div>
    </footer>
  );
}
