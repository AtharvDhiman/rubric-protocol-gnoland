import { Passport } from "@/components/Passport";

export const dynamic = "force-dynamic";
export const metadata = { title: "Race Passport / Rubric" };

export default function PassportPage({ params }: { params: Promise<{ wallet: string }> }) {
  return <Passport params={params} v24={false} />;
}
