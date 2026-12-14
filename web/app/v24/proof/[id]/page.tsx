import { ProofExplorer } from "@/components/ProofExplorer";
export const metadata = { title: "Bounty Proof / Onyx V24 / Rubric" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ProofExplorer v24 id={(await params).id} />;
}
