import { ProofExplorer } from "@/components/ProofExplorer";
import { hasOnyxArchive } from "@/lib/onyx-proofs";
import { network } from "@/lib/server/realm-context";
export const dynamic = "force-dynamic";
export const metadata = { title: "Proof Explorer / Rubric" };
export default function Page() {
  return <ProofExplorer showOnyx={hasOnyxArchive(network())} />;
}
