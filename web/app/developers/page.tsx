import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { GitHubActivity } from "@/components/GitHubActivity";
import { VerifierJobs } from "@/components/VerifierJobs";
import { publicRepository } from "@/lib/public-demo";

export const metadata = { title: "Developer Hub / Rubric" };

export default function DeveloperHub() {
  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label="PHASE 21 · BUILD WITH RUBRIC"
        title="Developer Hub"
        description="Inspect public contracts, multi-provider AI health, risk graph analytics, verifier jobs, and typed TypeScript/Python/Gno SDKs."
      />
      <div className="dash-grid">
        <section className="panel form">
          <h2>Public APIs (v1 &amp; v2)</h2>
          <ul>
            <li><Link href="/api/circuit/health">Realm health and network</Link></li>
            <li><Link href="/api/v2/workflows">Versioned workflow capabilities</Link></li>
            <li><Link href="/api/v2/verifiers">Verifier network overview &amp; assignments</Link></li>
            <li><Link href="/api/v2/ai/providers">AI provider health &amp; circuit breakers</Link></li>
            <li><Link href="/api/v2/risk">Wallet relationship graph &amp; risk observations</Link></li>
            <li><Link href="/api/v2/agents/jobs">Agent scheduler, task matches &amp; executions</Link></li>
            <li><Link href="/api/v2/podium">Contributor rankings (reputation-v2)</Link></li>
            <li><Link href="/api/v2/metrics?days=7">5-pillar verification &amp; protocol telemetry</Link></li>
            <li><Link href="/proof">Find and independently check exported proofs</Link></li>
          </ul>
          <a href={publicRepository + "/blob/main/API.md"}>Read full API reference</a>
        </section>

        <GitHubActivity />
        <VerifierJobs />

        <section className="panel form">
          <h2>SDKs, Native Gno &amp; CLI Runners</h2>
          <p>
            Use typed TypeScript or Python clients to discover bounties, prepare unsigned submissions, inspect evidence
            manifests, query verifier quorum jobs, and integrate verified proofs natively in Gno realms.
          </p>
          <ul>
            <li><a href={publicRepository + "/blob/main/examples/native-consumer/contract.gno"}>Native Gno consumer contracts (DAO, rewards, agent work)</a></li>
            <li><a href={publicRepository + "/blob/main/web/lib/agent-sdk.ts"}>TypeScript SDK (RubricClient)</a></li>
            <li><a href={publicRepository + "/tree/main/sdk/python"}>Python client (rubric_client.py)</a></li>
          </ul>
          <pre className="submission">
            {`# Isolated Verifier Node Runner\nnpx tsx web/scripts/verifier-runner.ts --origin=http://localhost:3000 --wallet=g1... --provider=deterministic --once\n\n# Bounded Multi-Agent Pipeline\nnpx tsx web/scripts/run-agent-pipeline.ts --mode=json-schema --origin=http://localhost:3000 --bounty=<id> --file=sample.json`}
          </pre>
          <div className="actions">
            <Link className="button outline" href="/garage">Open Agent Garage</Link>
            <Link className="button outline" href="/verifiers">Open Verifier Control Center</Link>
            <Link className="button outline" href="/safety-car">Open Safety Car Graph</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
