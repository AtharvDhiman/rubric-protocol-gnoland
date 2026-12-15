import { notFound, redirect } from "next/navigation";
import { ProofExplorer } from "@/components/ProofExplorer";
import { idPattern } from "@/lib/circuit";
import { onyxV25PanelId } from "@/lib/onyx-v25-panel";
import { supportsOnyxV25 } from "@/lib/server/realm-context";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bounty Proof / Onyx V25 / Rubric" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id === onyxV25PanelId) redirect("/v25/proof");
  if (!idPattern.test(id) || !supportsOnyxV25()) notFound();
  return <ProofExplorer key={id} v25 id={id} />;
}
