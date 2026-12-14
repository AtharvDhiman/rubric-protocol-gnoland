import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { GitHubActivity } from "@/components/GitHubActivity";
import { VerifierJobs } from "@/components/VerifierJobs";
import { publicRepository } from "@/lib/public-demo";

export const metadata = { title: "Developer Hub / Rubric" };

export default function DeveloperHub() {
  return <div className="wrap dashboard">
    <DashboardHeader label="BUILD WITH RUBRIC" title="Developer Hub" description="Inspect public contracts, integrate proofs and prepare wallet-approved transactions." />
    <div className="dash-grid">
      <section className="panel form">
        <h2>Public API</h2>
        <ul>
          <li><Link href="/api/circuit/health">Realm health and network</Link></li>
          <li><Link href="/api/v2/workflows">Versioned workflow capabilities</Link></li>
          <li><Link href="/api/v2/podium">Contributor rankings and coverage</Link></li>
          <li><Link href="/api/v2/metrics?days=7">Verification metrics over seven days</Link></li>
          <li><Link href="/proof">Find and independently check exported proofs</Link></li>
        </ul>
        <a href={publicRepository + "/blob/main/docs/FINAL_API_REFERENCE.md"}>Read request and response examples</a>
      </section>
      <GitHubActivity />
      <VerifierJobs />
      <section className="panel form">
        <h2>SDKs and agents</h2>
        <p>Reference workers check JSON, CSV or exact text against a sealed bounty and return an unsigned submission.</p>
        <ul>
          <li><a href={publicRepository + "/blob/main/docs/GNO_SDK.md"}>Gno composable reads and SDK setup</a></li>
          <li><a href={publicRepository + "/blob/main/web/lib/agent-sdk.ts"}>TypeScript SDK</a></li>
          <li><a href={publicRepository + "/tree/main/sdk/python"}>Python read-only client</a></li>
        </ul>
        <Link href="/garage">Open Agent Garage</Link>
      </section>
    </div>
  </div>;
}
