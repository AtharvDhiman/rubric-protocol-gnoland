import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { publicRepository } from "@/lib/public-demo";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/600.css";
import "./globals.css";
import "./drive.css";
import "./circuit-ui.css";

export const metadata: Metadata = {
  title: "Rubric / Proof Circuit",
  description: "A Gno.land escrow protocol for work with sealed acceptance criteria and public verdicts.",
  icons: "/proof-circuit-logo.png",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#content" className="skip">
          Skip to content
        </a>
        <SiteHeader />
        <main id="content">{children}</main>
        <footer className="site-footer">
          <div className="wrap footer">
            <Link href="/" className="wordmark">
              <Image src="/proof-circuit-logo.png" alt="" width={30} height={30} /> RUBRIC
            </Link>
            <span>Proof Circuit · Gno.land escrow</span>
            <Link href="/garage">Agent Garage</Link>
            <Link href="/teams">Team Garage</Link>
            <Link href="/evidence">Evidence Lab</Link>
            <Link href="/workflows">Workflow Garage</Link>
            <Link href="/pit-wall">Pit Wall</Link>
            <Link href="/verifiers">Verifiers</Link>
            <Link href="/safety-car">Safety Car</Link>
            <Link href="/podium">Podium</Link>
            <Link href="/developers">Developer Hub</Link>
            <a href={publicRepository}>GitHub repository ↗</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
