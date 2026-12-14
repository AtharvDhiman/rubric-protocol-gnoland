"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { WalletWebButton } from "@/components/WalletWebButton";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";

type Team = { id: string; owner: string; name: string; capabilities: string[]; role: "owner" | "invited" | "active";
  members: { wallet: string; status: "active" | "invited" }[] };

export default function TeamGarage() {
  const { api, prefix } = useRealmPaths();
  const path = api + "/teams";
  const session = useWalletWebSession();
  const { wallet } = session;
  const [snapshot, setSnapshot] = useState<{ wallet: string; teams: Team[] } | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const teams = snapshot?.wallet === wallet ? snapshot.teams : undefined;

  useEffect(() => {
    if (!wallet) return;
    const controller = new AbortController();
    requestJson<{ teams: Team[] }>(path, { signal: controller.signal })
      .then(({ teams }) => setSnapshot({ wallet, teams }))
      .catch(error => { if (!controller.signal.aborted) setNotice(error.message); });
    return () => controller.abort();
  }, [path, wallet]);

  async function mutate(payload: unknown) {
    if (!wallet || busy) return;
    setBusy(true);
    setNotice("");
    try {
      await requestJson(path, { payload });
      const { teams } = await requestJson<{ teams: Team[] }>(path);
      setSnapshot({ wallet, teams });
      setNotice("Team membership updated.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update the team.");
    } finally { setBusy(false); }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name")).trim();
    const capabilities = [...new Set(String(data.get("capabilities")).split(",").map(item => item.trim()).filter(Boolean))];
    void mutate({ action: "create", name, capabilities });
  }

  return <div className="wrap dashboard">
    <DashboardHeader label="COLLABORATIVE WORK" title="Team Garage" description="Invite contributor wallets and review team capabilities before sealing independent payout agreements.">
      <WalletWebButton session={session} />
    </DashboardHeader>
    <p role="status">{notice}</p>
    {wallet ? <div className="dash-grid">
      <section className="panel form">
        <h2>Create a team</h2>
        <form className="form" onSubmit={create}>
          <label>Team name<input name="name" required maxLength={60} /></label>
          <label>Capabilities, separated by commas<input name="capabilities" required maxLength={280} /></label>
          <button type="submit" className="button primary" disabled={busy}>Create team</button>
        </form>
        <p>Team membership is private to the relevant wallets. Native escrow uses a separate signed consent and exact sealed amounts.</p>
        <Link href={prefix + "/workflows"}>Open team escrow and milestone tools</Link>
      </section>
      <section className="panel form">
        <h2>Your teams and invitations</h2>
        {teams ? teams.length ? teams.map(team => <article key={team.id} className="form">
          <h3>{team.name}</h3>
          <p>{team.capabilities.join(" · ")}</p>
          <p><Link className="artifact-digest" href={`${prefix}/passport/${team.owner}`}>Owner {team.owner}</Link> · Your role {team.role}</p>
          {team.role !== "owner" && <div className="actions">
            {team.role === "invited" && <button className="button primary" disabled={busy} type="button"
              onClick={() => void mutate({ action: "accept", team: team.id })}>Accept invitation</button>}
            <button className="button outline" disabled={busy} type="button"
              onClick={() => void mutate({ action: "leave", team: team.id })}>{team.role === "invited" ? "Decline invitation" : "Leave team"}</button>
          </div>}
          <ul>{team.members.map(member => <li key={member.wallet}>
            <Link className="artifact-digest" href={`${prefix}/passport/${member.wallet}`}>{member.wallet}</Link> · {member.status}
            {team.role === "owner" && <button className="button outline" disabled={busy} type="button"
              onClick={() => void mutate({ action: "remove", team: team.id, wallet: member.wallet })}>Remove member</button>}
          </li>)}</ul>
          {team.role === "owner" && <form className="form" onSubmit={event => {
            event.preventDefault();
            const address = String(new FormData(event.currentTarget).get("wallet")).trim();
            void mutate({ action: "invite", team: team.id, wallet: address });
          }}>
            <label>Contributor wallet<input name="wallet" required maxLength={40} /></label>
            <button type="submit" className="button outline" disabled={busy}>Invite wallet</button>
          </form>}
        </article>) : <p>No teams or invitations for this wallet.</p> : <p>Reading teams…</p>}
      </section>
    </div> : <section className="panel form"><h2>Wallet access</h2><p>Sign in with Adena to create a team or view invitations.</p></section>}
  </div>;
}
