import { DashboardHeader } from "@/components/DashboardHeader";
import { SafetyCarGraph } from "@/components/SafetyCarGraph";

export const metadata = {
  title: "Safety Car Wallet Graph · Rubric Proof Circuit",
  description: "Interactive confirmed-chain wallet relationship graph, circular payment detection, and explainable anomaly indicators.",
};

export default function SafetyCarPage() {
  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label="PHASE 6 & 7 · SAFETY CAR"
        title="Wallet Graph & Risk Analysis"
        description="Inspect confirmed Gno wallet relationships, connected components, reciprocal/circular flows, and explainable advisory anomalies."
      />
      <SafetyCarGraph />
    </div>
  );
}
