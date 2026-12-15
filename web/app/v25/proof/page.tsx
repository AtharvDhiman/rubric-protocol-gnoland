import { FileCheck2, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardHeader } from "@/components/DashboardHeader";
import { OnyxPanelArchive } from "@/components/OnyxPanelArchive";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";

export const dynamic = "force-dynamic";
export const metadata = { title: "Five-minute review panel / Onyx V25 / Rubric" };

export default async function Page() {
  const record = await readPanelArchive();
  if (!record) notFound();
  return <div className="wrap dashboard proof-explorer">
    <DashboardHeader label={<><FileCheck2 size={17} aria-hidden /> Onyx V25 · Testnet archive</>}
      title="PANEL PAYOUT"
      description="The test operator controlled the creator, worker, verifier and reviewer wallets. Select Verify proof to check the archived evidence, votes and payout against Onyx.">
      <Link className="button outline" href="/v24/proof">Proof Explorer <ArrowUpRight size={15} aria-hidden /></Link>
    </DashboardHeader>
    <OnyxPanelArchive record={record} />
  </div>;
}
