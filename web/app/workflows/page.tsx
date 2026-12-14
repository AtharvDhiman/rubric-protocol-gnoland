import { BountyWorkflows } from "@/components/BountyWorkflows";
import { idPattern } from "@/lib/circuit";

export default async function Workflows({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const bounty = typeof id === "string" && idPattern.test(id) ? id : "";
  return <BountyWorkflows key={bounty} initialId={bounty} />;
}
