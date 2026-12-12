import { ProofExplorer } from "@/components/ProofExplorer";
export const metadata = { title: "Bounty Proof / Rubric" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ProofExplorer id={(await params).id} />;
}
