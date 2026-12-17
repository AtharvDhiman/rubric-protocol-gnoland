import { Suspense } from "react";
import { Circuit } from "@/components/Circuit";

export const metadata = {
  title: "Mainnet bounties / Rubric Proof Circuit",
  description: "Review real GNOT escrow terms, submit evidence and reclaim expired bounties on Gno.land mainnet.",
};

export default function MainnetCircuit() {
  return (
    <Suspense fallback={<div className="wrap dashboard">Loading mainnet race control…</div>}>
      <Circuit mainnet />
    </Suspense>
  );
}
