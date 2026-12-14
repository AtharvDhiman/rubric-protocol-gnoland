import { ProofExplorer } from "@/components/ProofExplorer";
import { hasOnyxArchive } from "@/lib/onyx-proofs";
import { network } from "@/lib/server/realm-context";
export const dynamic = "force-dynamic";
export const metadata = { title: "Proof Explorer / Onyx V24 / Rubric" };
export default function Page() {
  return <ProofExplorer v24 showOnyx={hasOnyxArchive(network())} />;
}
