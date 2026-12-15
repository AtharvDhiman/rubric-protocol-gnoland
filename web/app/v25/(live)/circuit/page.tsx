import { Suspense } from "react";
import { Circuit } from "@/components/Circuit";

export const metadata = { title: "Onyx V25 Race Control / Rubric" };

export default function Page() {
  return (
    <Suspense fallback={<div className="wrap dashboard">Loading Onyx V25 race control…</div>}>
      <Circuit v25 />
    </Suspense>
  );
}
