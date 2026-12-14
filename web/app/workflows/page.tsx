import { BountyWorkflows } from "@/components/BountyWorkflows";
import { idPattern } from "@/lib/circuit";

export default async function Workflows({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <BountyWorkflows initialId={id && idPattern.test(id) ? id : ""} />;
}
