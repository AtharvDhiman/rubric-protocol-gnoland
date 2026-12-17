import { notFound } from "next/navigation";
import { ProofExplorer } from "@/components/ProofExplorer";
import { idPattern } from "@/lib/circuit";

export const metadata = { title: "Bounty proof / Mainnet / Rubric" };

export default async function MainnetProof({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idPattern.test(id)) notFound();
  return <ProofExplorer key={id} mainnet id={id} />;
}
