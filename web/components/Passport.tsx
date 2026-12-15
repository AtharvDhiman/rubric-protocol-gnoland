import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardHeader } from "@/components/DashboardHeader";
import { ShareQr } from "@/components/ShareQr";
import { addressPattern, gnot } from "@/lib/circuit";
import { getPassport } from "@/lib/server/passport";

import { inOnyxV24, inOnyxV25 } from "@/lib/server/realm-context";
import { realmPaths } from "@/lib/realm-paths";
import { scopedHref } from "@/lib/public-demo";

export async function Passport({ params, v24, v25 = false }: { params: Promise<{ wallet: string }>; v24: boolean; v25?: boolean }) {
  const { prefix, api } = realmPaths(v25 ? "/v25" : v24 ? "/v24" : "");
  const { wallet } = await params;
  if (!addressPattern.test(wallet)) notFound();
  const scoped = v25 ? inOnyxV25 : inOnyxV24;
  const profile = await (v24 || v25 ? scoped(() => getPassport(wallet), () => null) : getPassport(wallet)).catch(() => null);
  const v2 = profile?.reputationV2;

  return (
    <div className="wrap dashboard">
      <DashboardHeader
        label={v25 ? "Onyx V25" : v24 ? "Onyx V24" : profile?.chainId ?? "Wallet profile"}
        title="RACE PASSPORT"
        description="Versioned on-chain reputation breakdown, reviewer reliability, and verified settlement records."
      />
      <section className="panel detail proof">
        <h2>Wallet reputation &amp; activity</h2>
        <code>{wallet}</code>
        {profile && v2 ? (
          <>
            <div className="badge-row">
              <span className="pill lime">Formula: {v2.formulaVersion}</span>
              <span className="pill">Sample Sufficiency: {v2.sampleSufficiency}</span>
              <span className={`pill ${profile.coverage.isComplete ? "lime" : "warn"}`}>
                Index Coverage: {profile.coverage.indexedHeight ?? "N/A"} / {profile.coverage.headHeight ?? "N/A"}
              </span>
            </div>

            <div className="metrics">
              <div className="panel metric">
                <span>Contributor Reputation</span>
                <strong>{v2.contributorScore}/100</strong>
              </div>
              <div className="panel metric">
                <span>Counterparty Diversity</span>
                <strong>{v2.diversityScore}/100</strong>
              </div>
              <div className="panel metric">
                <span>Completion Consistency</span>
                <strong>{v2.consistencyScore}/100</strong>
              </div>
            </div>

            <dl>
              <dt>Qualifying payouts</dt>
              <dd>{profile.activity.paid}</dd>
              <dt>Rewards earned</dt>
              <dd>{gnot(profile.activity.gnot)} GNOT</dd>
              <dt>Distinct paying creators</dt>
              <dd>{profile.activity.counterparties}</dd>
              <dt>Recorded creator activity</dt>
              <dd>{profile.activity.posted} bounties</dd>
              <dt>Review decisions</dt>
              <dd>{profile.activity.reviews}</dd>
              <dt>Dispute outcomes (disputed / settled / refunded)</dt>
              <dd>
                {v2.disputeOutcomes.disputed} / {v2.disputeOutcomes.settledAfterDispute} /{" "}
                {v2.disputeOutcomes.refundedAfterDispute}
              </dd>
            </dl>

            <div className="viz-card">
              <h3>Reviewer &amp; Verifier Reliability</h3>
              <p className="muted">{v2.reviewerReliability.explanation}</p>
              <dl>
                <dt>Reliability score</dt>
                <dd>
                  {v2.reviewerReliability.reliabilityScore !== null
                    ? `${v2.reviewerReliability.reliabilityScore}/100`
                    : "Insufficient review history (unpenalized)"}
                </dd>
                <dt>Objective non-overturn stability</dt>
                <dd>
                  {v2.reviewerReliability.objectiveNonOverturnRate !== null
                    ? `${v2.reviewerReliability.objectiveNonOverturnRate}%`
                    : "N/A"}
                </dd>
                <dt>Subjective quorum agreement rate</dt>
                <dd>
                  {v2.reviewerReliability.subjectiveAgreementRate !== null
                    ? `${v2.reviewerReliability.subjectiveAgreementRate}%`
                    : "N/A"}
                </dd>
                <dt>Verified quorum votes / Mean response</dt>
                <dd>
                  {v2.reviewerReliability.verifiedQuorumVotes} votes ·{" "}
                  {v2.reviewerReliability.avgResponseMs !== null ? `${v2.reviewerReliability.avgResponseMs} ms` : "N/A"}
                </dd>
              </dl>
            </div>

            <p className="muted">{v2.limitations.join(" ")}</p>

            <div className="actions">
              <Link href={api + "/passport?wallet=" + wallet} className="button outline">
                Inspect JSON summary
              </Link>
              <Link href={prefix + "/safety-car?wallet=" + wallet} className="button outline">
                Inspect Wallet Graph
              </Link>
            </div>
            <ShareQr path={prefix + "/passport/" + wallet} label="QR code for this public wallet passport" />

            <h3>Evidence-backed category skills</h3>
            {v2.categoryExperience.length ? (
              <ul>
                {v2.categoryExperience.map((item) => (
                  <li key={item.category}>
                    {item.category} · {item.paid} qualifying payouts ({item.sharePct}% share)
                  </li>
                ))}
              </ul>
            ) : (
              <p>No categorized payouts are indexed.</p>
            )}
            {profile.team.length > 0 && (
              <>
                <h3>Team contributions</h3>
                <ul>
                  {profile.team.map((item) => (
                    <li key={item.id}>
                      <Link href={`${prefix}/proof/${item.id}`}>{item.id}</Link> · {gnot(item.reward)} GNOT
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>Recent indexed bounties</h3>
            {profile.recent.length ? (
              <ul>
                {profile.recent.map((task) => (
                  <li key={task.id}>
                    <Link href={prefix + "/proof/" + task.id}>{task.id}</Link> · {task.role} · {task.status}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No matching indexed activity yet.</p>
            )}
          </>
        ) : (
          <p role="status">Wallet activity is unavailable. Retry when the configured realm and index are reachable.</p>
        )}
        <div className="actions">
          <Link href={scopedHref(prefix, "/proof")}>Search Proof Explorer</Link>
          <Link href={prefix + "/podium"}>See contributor rankings</Link>
        </div>
      </section>
    </div>
  );
}
