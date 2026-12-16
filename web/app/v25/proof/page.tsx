import { FileCheck2, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardHeader } from "@/components/DashboardHeader";
import { MainnetReceipt } from "@/components/MainnetReceipt";
import { OnyxPanelArchive } from "@/components/OnyxPanelArchive";
import { ProofExplorer } from "@/components/ProofExplorer";
import { proofSearchValue } from "@/lib/proof-search";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";
import { supportsOnyxV25 } from "@/lib/server/realm-context";

export const dynamic = "force-dynamic";
export const metadata = { title: "Proof Explorer and panel payout / Onyx V25 / Rubric" };

type Search = { search?: string | string[]; q?: string | string[] };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const enabled = supportsOnyxV25();
  const record = await readPanelArchive();
  // Keep the published panel permalink stable. Even an empty search parameter
  // explicitly requests the live explorer rather than the archived payout.
  if (params.search !== undefined || params.q !== undefined) {
    if (!enabled) notFound();
    const query = proofSearchValue(params.search ?? params.q);
    return <ProofExplorer key={query} initialQuery={query} v25 showPanelArchive={Boolean(record)} />;
  }
  if (!record) notFound();
  return <div className="wrap dashboard proof-explorer">
    <DashboardHeader label={<><FileCheck2 size={17} aria-hidden /> Onyx V25 · Testnet archive</>}
      title="PANEL PAYOUT"
      description="The test operator controlled the creator, worker, verifier and reviewer wallets. Select Verify proof to check the archived evidence, votes and payout against Onyx.">
      <Link className="button outline" href={enabled ? "/v25/proof?search=" : "/v24/proof"}>Proof Explorer <ArrowUpRight size={15} aria-hidden /></Link>
    </DashboardHeader>
    <OnyxPanelArchive record={record} />
    <MainnetReceipt />
  </div>;
}
