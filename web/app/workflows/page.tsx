import { BountyWorkflows } from "@/components/BountyWorkflows";
import { idPattern } from "@/lib/circuit";

export default async function Workflows({ searchParams }: { searchParams: Promise<{ id?: string; project?: string }> }) {
  const { id, project } = await searchParams;
  const bounty = typeof id === "string" && idPattern.test(id) ? id : "";
  const group = !bounty && typeof project === "string" && idPattern.test(project) ? project : "";
  return <BountyWorkflows key={bounty + ":" + group} initialId={bounty} initialProject={group} />;
}
