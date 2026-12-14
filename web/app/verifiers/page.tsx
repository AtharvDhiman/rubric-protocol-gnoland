import { DashboardHeader } from "@/components/DashboardHeader";
import { VerifierControlCenter } from "@/components/VerifierControlCenter";

export const metadata = {
  title: "Verifier Control Center · Rubric Proof Circuit",
  description: "Independent verifier quorum registration, job leases, vote preparation, agreement rates, and challenge monitoring.",
};

export default function VerifiersPage() {
  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label="PHASE 4 · QUORUM NETWORK"
        title="Verifier Control Center"
        description="Monitor registered verifiers, agreement metrics, conflict guards, lease recovery, and quorum voting progress."
      />
      <VerifierControlCenter />
    </div>
  );
}
