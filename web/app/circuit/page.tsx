import { Suspense } from "react";
import { Circuit } from "@/components/Circuit";

export const metadata = { title: "Race Control / Rubric" };
export default function Page() {
  return <Suspense fallback={<div className="wrap dashboard">Loading race control…</div>}><Circuit /></Suspense>;
}
