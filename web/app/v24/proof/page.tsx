import { ProofExplorer } from "@/components/ProofExplorer";
import { hasOnyxArchive } from "@/lib/onyx-proofs";
import { proofSearchValue } from "@/lib/proof-search";
import { network } from "@/lib/server/realm-context";
import { readPanelArchive } from "@/lib/server/onyx-v25-archive";
export const dynamic = "force-dynamic";
export const metadata = { title: "Proof Explorer / Onyx V24 / Rubric" };
export default async function Page({ searchParams }: { searchParams: Promise<{ search?: string; q?: string }> }) {
  const params = await searchParams;
  const query = proofSearchValue(params.search ?? params.q);
  return <ProofExplorer key={query} initialQuery={query} v24 showOnyx={hasOnyxArchive(network())}
    showPanelArchive={!query && Boolean(await readPanelArchive())} />;
}
