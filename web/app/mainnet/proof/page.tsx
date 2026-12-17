import { ProofExplorer } from "@/components/ProofExplorer";
import { proofSearchValue } from "@/lib/proof-search";

export const metadata = { title: "Proof Explorer / Mainnet / Rubric" };

type Search = { search?: string | string[]; q?: string | string[] };

export default async function MainnetProofs({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const query = proofSearchValue(params.search ?? params.q);
  return <ProofExplorer key={query} mainnet initialQuery={query} />;
}
