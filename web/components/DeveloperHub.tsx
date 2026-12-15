"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { GitHubActivity } from "@/components/GitHubActivity";
import { VerifierJobs } from "@/components/VerifierJobs";
import { publicRepository, scopedHref } from "@/lib/public-demo";

export function DeveloperHub() {
  const { api, prefix, circuitApi, v24, v25 } = useRealmPaths();
  const version = v25 ? "V25" : v24 ? "V24" : "";
  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label="BUILD WITH RUBRIC"
        title="Developer Hub"
        description="Inspect public contracts, multi-provider AI health, risk graph analytics, verifier jobs, and typed TypeScript/Python/Gno SDKs."
      />
      <div className="dash-grid">
        <section className="panel form">
          <h2>Public APIs {version ? "(Onyx " + version + ")" : "(v1 & v2)"}</h2>
          <ul>
            <li><Link href={circuitApi + "/health"}>Realm health and network</Link></li>
            <li><Link href={api + "/workflows"}>Versioned workflow capabilities</Link></li>
            <li><Link href={api + "/verifiers"}>Verifier network overview &amp; assignments</Link></li>
            <li><Link href={api + "/ai/providers"}>AI provider health &amp; circuit breakers</Link></li>
            <li><Link href={api + "/risk"}>Wallet relationship graph &amp; risk observations</Link></li>
            <li><Link href={api + "/agents/jobs"}>Agent scheduler, task matches &amp; executions</Link></li>
            <li><Link href={api + "/podium"}>Contributor rankings (reputation-v2)</Link></li>
            <li><Link href={api + "/metrics?days=7"}>5-pillar verification &amp; protocol telemetry</Link></li>
            <li><Link href={scopedHref(prefix, "/proof")}>Find and independently check exported proofs</Link></li>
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
            {`cd web
# Prepare a report without broadcasting
npx tsx scripts/verifier-runner.ts --origin=http://localhost:3000${version ? " --" + version.toLowerCase() : ""} --home="$VERIFIER_HOME" --key="$VERIFIER_KEY" --provider=deterministic --once

# Check evidence against a bounty
npx tsx scripts/run-agent-pipeline.ts --mode=json-schema --origin=http://localhost:3000${version ? " --" + version.toLowerCase() : ""} --bounty="$BOUNTY_ID" --file=sample.json`}
          </pre>
          {version && <p>For {version}, use <code>--{version.toLowerCase()}</code> with the Onyx chain ID and the exact {version} realm in your verifier configuration.</p>}
          <p>Set <code>RUBRIC_CHAIN_ID</code>, <code>RUBRIC_RPC</code> and <code>RUBRIC_REALM</code> for the same network
            as the local app. Set <code>VERIFIER_HOME</code> to the isolated keyring directory and <code>VERIFIER_KEY</code> to
            its key name. The optional <code>--auto-vote</code> mode is limited to dev or Onyx and requires <code>--out</code>
            pointing to an existing directory. For the pipeline, set <code>BOUNTY_ID</code> and supply your own evidence file.</p>
          <div className="actions">
            <Link className="button outline" href={prefix + "/garage"}>Open Agent Garage</Link>
            <Link className="button outline" href={prefix + "/verifiers"}>Open Verifier Control Center</Link>
            <Link className="button outline" href={prefix + "/safety-car"}>Open Safety Car Graph</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
