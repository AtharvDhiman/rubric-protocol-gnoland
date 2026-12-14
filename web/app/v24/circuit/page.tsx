import { Suspense } from "react";
import { Circuit } from "@/components/Circuit";

export const metadata = { title: "Onyx V24 Race Control / Rubric" };

export default function Page() {
  return (
    <Suspense fallback={<div className="wrap dashboard">Loading Onyx V24 race control…</div>}>
      <Circuit v24 />
    </Suspense>
  );
}
