import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardHeader } from "@/components/DashboardHeader";
import { ShareQr } from "@/components/ShareQr";
import { addressPattern, gnot } from "@/lib/circuit";
import { getPassport } from "@/lib/server/passport";

export const dynamic = "force-dynamic";
export const metadata = { title: "Race Passport / Rubric" };

export default async function Passport({ params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  if (!addressPattern.test(wallet)) notFound();
  const profile = await getPassport(wallet).catch(() => null);
  return <div className="wrap dashboard">
    <DashboardHeader label={profile?.chainId ?? "Wallet profile"} title="RACE PASSPORT"
      description="Public activity associated with a Gno wallet." />
    <section className="panel detail proof">
      <h2>Wallet activity</h2><code>{wallet}</code>
      {profile ? <>
        <dl>
          <dt>Qualifying payouts</dt><dd>{profile.activity.paid}</dd>
          <dt>Rewards earned</dt><dd>{gnot(profile.activity.gnot)} GNOT</dd>
          <dt>Distinct paying creators</dt><dd>{profile.activity.counterparties}</dd>
          <dt>Recorded creator activity</dt><dd>{profile.activity.posted} bounties</dd>
          <dt>Review decisions</dt><dd>{profile.activity.reviews}</dd>
        </dl>
        <p>Indexed settlement counts use distinct addresses and bounties of at least 0.1 GNOT. Coverage depends on the receipt index. A wallet profile does not prove anyone’s identity.</p>
        <Link href={"/api/v2/passport?wallet=" + wallet} className="button outline">Inspect JSON summary</Link>
        <ShareQr path={"/passport/" + wallet} label="QR code for this public wallet passport" />
        <h3>Categories with qualifying work</h3>
        {profile.activity.skills.length ? <ul>{profile.activity.skills.map(item =>
          <li key={item.category}>{item.category} · {item.paid} payouts</li>)}</ul> : <p>No categorized payouts are indexed.</p>}
        {profile.team.length > 0 && <><h3>Team contributions</h3><ul>{profile.team.map(item => <li key={item.id}>
          <Link href={`/proof/${item.id}`}>{item.id}</Link> · {gnot(item.reward)} GNOT
        </li>)}</ul></>}
        <h3>Recent indexed bounties</h3>
        {profile.recent.length ? <ul>{profile.recent.map(task => <li key={task.id}>
          <Link href={"/proof/" + task.id}>{task.id}</Link> · {task.role} · {task.status}
        </li>)}</ul> : <p>No matching indexed activity yet.</p>}
      </> : <p role="status">Wallet activity is unavailable. Retry when the configured realm and index are reachable.</p>}
      <Link href="/proof">Search Proof Explorer</Link>
      <Link href="/podium">See contributor rankings</Link>
    </section>
  </div>;
}
