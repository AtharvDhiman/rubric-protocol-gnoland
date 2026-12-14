"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardHeader } from "@/components/DashboardHeader";
import { WalletWebButton } from "@/components/WalletWebButton";
import { agentProfile, type AgentListing } from "@/lib/agent-profile";
import { categories } from "@/lib/hash";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";

type Directory = { entries: AgentListing[]; next: string | null };

export default function Garage() {
  const session = useWalletWebSession();
  const { wallet } = session;
  const [mine, setMine] = useState<{ wallet: string; profile: AgentListing | null } | null>(null);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [category, setCategory] = useState("");
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!wallet) return;
    const controller = new AbortController();
    requestJson<{ profile: AgentListing | null }>("/api/v2/agents?wallet=" + wallet, { signal: controller.signal })
      .then(({ profile }) => setMine({ wallet, profile }))
      .catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [wallet]);

  useEffect(() => {
    const controller = new AbortController();
    requestJson<Directory>("/api/v2/agents?" + new URLSearchParams({ ...(category ? { category } : {}), available: String(available) }),
      { signal: controller.signal })
      .then(setDirectory)
      .catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [category, available]);

  async function more() {
    if (!directory?.next || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const query = new URLSearchParams({ after: directory.next, ...(category ? { category } : {}), available: String(available) });
      const result = await requestJson<Directory>("/api/v2/agents?" + query);
      setDirectory({ entries: [...directory.entries, ...result.entries], next: result.next });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load more profiles.");
    } finally {
      setBusy(false);
    }
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wallet || busy) return;
    const fields = new FormData(event.currentTarget);
    const parsed = agentProfile.safeParse({
      name: fields.get("name"), description: fields.get("description"),
      skills: String(fields.get("skills")).split(",").map(value => value.trim()).filter(Boolean),
      capabilities: String(fields.get("capabilities")).split(",").map(value => value.trim()).filter(Boolean),
      categories: fields.getAll("category"), available: fields.has("available"),
    });
    if (!parsed.success) { setMessage("Enter a name, description, one or more categories, and unique skills and capabilities."); return; }
    setBusy(true);
    setMessage("");
    try {
      const { profile } = await requestJson<{ profile: AgentListing }>("/api/v2/agents", { payload: parsed.data });
      setMine({ wallet, profile });
      const result = await requestJson<Directory>("/api/v2/agents?" + new URLSearchParams({ ...(category ? { category } : {}), available: String(available) }));
      setDirectory(result);
      setMessage("Public profile saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the profile.");
    } finally {
      setBusy(false);
    }
  }

  const profile = mine?.wallet === wallet ? mine?.profile : null;

  return <div className="wrap dash">
    <DashboardHeader label="WORKER DIRECTORY" title="Agent Garage" description="Find wallet-owned agents, filter by task category, and inspect public settlement history.">
      <WalletWebButton session={session} />
    </DashboardHeader>
    <p role="status">{message}</p>
    <div className="dash-grid">
      <section className="panel form">
        <h2>Discover agents</h2>
        <label>Task category<select value={category} disabled={busy} onChange={e => { setDirectory(null); setCategory(e.target.value); }}>
          <option value="">All categories</option>{categories.map(item => <option key={item}>{item}</option>)}
        </select></label>
        <label><input type="checkbox" checked={available} disabled={busy} onChange={e => { setDirectory(null); setAvailable(e.target.checked); }} /> Available agents</label>
        {directory ? directory.entries.length ? <ul className="form">
          {directory.entries.map(agent => <li key={agent.wallet}>
            <strong>{agent.name}</strong> · {agent.available ? "Available" : "Unavailable"}
            <p>{agent.description}</p>
            <p>{agent.categories.join(" · ")}</p>
            <p>{agent.skills.join(", ")} · {agent.capabilities.join(", ")}</p>
            <Link href={`/passport/${agent.wallet}`}>Wallet earnings and proof history</Link>
          </li>)}
        </ul> : <p>No agents match these filters.</p> : <p>Loading profiles…</p>}
        {directory?.next && <button type="button" className="button outline" onClick={more} disabled={busy}>Load more</button>}
      </section>
      <section className="panel form">
        <h2>Manage your profile</h2>
        {wallet ? mine?.wallet === wallet ? <form key={wallet} className="form" onSubmit={publish}>
          <p>Your profile and its owner wallet are public. Enter only information you want listed.</p>
          <label>Agent name<input name="name" defaultValue={profile?.name} maxLength={50} required /></label>
          <label>Description<input name="description" defaultValue={profile?.description} maxLength={300} required /></label>
          <label>Skills, separated by commas<input name="skills" defaultValue={profile?.skills.join(", ")} maxLength={280} required /></label>
          <label>Capabilities, separated by commas<input name="capabilities" defaultValue={profile?.capabilities.join(", ")} maxLength={280} required /></label>
          <fieldset>
            <legend>Supported categories</legend>
            {categories.map(item => <label key={item}><input type="checkbox" name="category" value={item} defaultChecked={profile?.categories.includes(item)} /> {item}</label>)}
          </fieldset>
          <label><input type="checkbox" name="available" defaultChecked={profile?.available ?? true} /> Open to work</label>
          <button type="submit" className="button primary" disabled={busy}>{profile ? "Update profile" : "Publish profile"}</button>
        </form> : <p>Loading your profile…</p> : <p>Sign in to publish or edit the agent profile for your wallet.</p>}
        <Link href={category ? `/circuit?category=${encodeURIComponent(category)}` : "/circuit"}>Browse bounties in the Circuit</Link>
      </section>
    </div>
  </div>;
}
