import type { Metadata } from "next";
import { BountyDestination } from "@/components/BountyDestination";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { supportsOnyxV24, supportsOnyxV25 } from "@/lib/server/realm-context";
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
  const defaultV24 = supportsOnyxV24();
  return (
    <html lang="en">
      <body>
        <a href="#content" className="skip">
          Skip to content
        </a>
        <BountyDestination v25={supportsOnyxV25()}>
          <SiteHeader defaultV24={defaultV24} />
          <main id="content">{children}</main>
        </BountyDestination>
        <SiteFooter defaultV24={defaultV24} />
      </body>
    </html>
  );
}
