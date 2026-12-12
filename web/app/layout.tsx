import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { MoveUpRight } from "lucide-react";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/600.css";
import "./globals.css";
import "./drive.css";

export const metadata: Metadata = {
  title: "Rubric / Proof Circuit",
  description: "A Gno.land escrow protocol for work with sealed acceptance criteria and public verdicts.",
  icons: "/proof-circuit-logo.png",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>
    <a href="#content" className="skip">Skip to content</a>
    <header className="topbar"><div className="wrap top-inner">
      <Link href="/" className="wordmark" aria-label="Rubric home"><Image src="/proof-circuit-logo.png" alt="" width={38} height={38} /> RUBRIC<span>/ PROOF CIRCUIT</span></Link>
      <nav aria-label="Primary navigation"><Link href="/#format">Drive the circuit</Link><Link href="/demo">Try demo</Link><Link href="/proof">Proof Explorer</Link><Link href="/circuit?view=stats">Telemetry</Link></nav>
      <Link href="/circuit" className="button outline launch">Launch app <MoveUpRight size={15} /></Link>
    </div></header>
    <main id="content">{children}</main>
    <footer className="wrap footer"><Link href="/" className="wordmark"><Image src="/proof-circuit-logo.png" alt="" width={26} height={26} /> RUBRIC</Link><span>Proof Circuit · Gno.land escrow</span><a href="https://docs.gno.land/">Gno.land docs ↗</a></footer>
  </body></html>;
}
