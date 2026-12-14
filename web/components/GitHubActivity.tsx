"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { useEffect, useState, type FormEvent } from "react";
import { WalletWebButton } from "./WalletWebButton";
import { requestJson, useWalletWebSession } from "@/lib/wallet-web";

type Activity = { event: string; action: string; resource: string; time: number };
type Subscription = {
  repository: string;
  ownerWallet: string;
  trackIssues: boolean;
  trackPrs: boolean;
  trackWorkflows: boolean;
  active: boolean;
  lastDeliveryAt: number | null;
  lastError: string;
  updatedAt: number;
};
type IntegrationHealth = {
  webhookSignatureVerification: string;
  configuredRepoCount: number;
  evidenceTokenConfigured: boolean;
  privateRepositories: { supported: boolean; status: string; reason: string };
};
type RepoSnapshot = {
  repository: string;
  visibility: string;
  capturedAt: string;
  issues: { number: number; title: string; state: string; url: string }[];
  pulls: { number: number; title: string; state: string; url: string; sha: string }[];
  workflowRuns: { id: number; name: string; status: string; conclusion: string | null; url: string }[];
};

export function GitHubActivity() {
  const { api } = useRealmPaths();
  const session = useWalletWebSession();
  const canEdit = Boolean(session.wallet && !session.busy && !session.problem);
  const [entries, setEntries] = useState<Activity[] | null>(null);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [configuredRepos, setConfiguredRepos] = useState<string[]>([]);
  const [health, setHealth] = useState<IntegrationHealth | null>(null);
  const [snapshot, setSnapshot] = useState<RepoSnapshot | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadStatus() {
    try {
      const data = await requestJson<{
        configuredRepos: string[];
        subscriptions: Subscription[];
        health: IntegrationHealth;
      }>(api + "/github/subscriptions");
      setConfiguredRepos(data.configuredRepos);
      setSubscriptions(data.subscriptions);
      setHealth(data.health);
    } catch {
      // Optional telemetry view if offline or rate limited
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    requestJson<{
      configuredRepos: string[];
      subscriptions: Subscription[];
      health: IntegrationHealth;
    }>(api + "/github/subscriptions", { signal: controller.signal })
      .then((data) => {
        setConfiguredRepos(data.configuredRepos);
        setSubscriptions(data.subscriptions);
        setHealth(data.health);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [api]);

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("repo") ?? "").trim();
    if (!value || busy) return;
    setEntries(null);
    setSnapshot(null);
    setNotice("");
    setBusy(true);
    try {
      const result = await requestJson<{ entries: Activity[] }>(
        api + "/github/events?" + new URLSearchParams({ repo: value }),
      );
      setEntries(result.entries);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "GitHub activity is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canEdit) return;
    const form = new FormData(event.currentTarget);
    const repository = String(form.get("subRepo") ?? "").trim();
    if (!repository) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<{ subscribed: boolean; snapshot: RepoSnapshot }>(
        api + "/github/subscriptions",
        {
          payload: {
            action: "subscribe",
            repository,
            trackIssues: form.get("trackIssues") === "on",
            trackPrs: form.get("trackPrs") === "on",
            trackWorkflows: form.get("trackWorkflows") === "on",
          },
        },
      );
      setSnapshot(res.snapshot);
      setNotice(`Subscribed public repository ${repository} and refreshed evidence baseline.`);
      await loadStatus();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Repository subscription failed.");
    } finally {
      setBusy(false);
    }
  }

  async function setSubscription(sub: Subscription) {
    if (busy || !canEdit || sub.ownerWallet !== session.wallet) return;
    setBusy(true);
    try {
      const { repository, trackIssues, trackPrs, trackWorkflows } = sub;
      await requestJson(api + "/github/subscriptions", {
        payload: { action: "subscribe", repository, trackIssues, trackPrs, trackWorkflows, active: !sub.active },
      });
      setNotice(sub.active ? "Notifications paused." : "Notifications resumed.");
      await loadStatus();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update notifications.");
    } finally { setBusy(false); }
  }

  async function refreshRepo(repository: string) {
    if (busy || !canEdit) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await requestJson<{ refreshed: boolean; digest: string; snapshot: RepoSnapshot }>(
        api + "/github/subscriptions",
        { payload: { action: "refresh", repository } },
      );
      setSnapshot(res.snapshot);
      setNotice(`Evidence snapshot refreshed (${res.digest.slice(0, 12)}...).`);
      await loadStatus();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Refresh failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel form">
      <h2>GitHub automation &amp; repository integration</h2>
      <p>
        Verify signed webhook deliveries, manage public repository subscriptions, inspect open issues/PRs/CI workflows,
        and refresh anchored public evidence.
      </p>

      <WalletWebButton session={session} />
      {health && (
        <div className="badge-row" role="status">
          <span className="pill">Webhook HMAC: {health.webhookSignatureVerification}</span>
          <span className="pill">Configured Webhook Repos: {configuredRepos.length ? configuredRepos.join(", ") : "none"}</span>
          <span className="pill">
            Private Repos: {health.privateRepositories.status.replaceAll("_", " ")}
          </span>
        </div>
      )}
      {health && <p className="muted">{health.privateRepositories.reason}</p>}

      <form className="form" onSubmit={subscribe}>
        <label>
          Public owner/repository to subscribe
          <input name="subRepo" placeholder="owner/repo" maxLength={201} required />
        </label>
        <div className="badge-row">
          <label className="check-inline">
            <input type="checkbox" name="trackIssues" defaultChecked /> Track issues
          </label>
          <label className="check-inline">
            <input type="checkbox" name="trackPrs" defaultChecked /> Track PRs
          </label>
          <label className="check-inline">
            <input type="checkbox" name="trackWorkflows" defaultChecked /> Track workflows
          </label>
        </div>
        <button className="button outline" disabled={busy || !canEdit}>
          {busy ? "Working…" : "Subscribe public repo (wallet auth)"}
        </button>
      </form>

      {subscriptions.length > 0 && (
        <div>
          <h3>Repository subscriptions</h3>
          <ul>
            {subscriptions.map((sub) => (
              <li key={sub.repository}>
                <strong>{sub.repository}</strong> ({[sub.trackIssues && "Issues", sub.trackPrs && "PRs", sub.trackWorkflows && "CI"].filter(Boolean).join(", ")})
                {sub.lastDeliveryAt ? ` · Last updated ${new Date(sub.lastDeliveryAt).toLocaleString()}` : ""}
                {sub.lastError ? ` · Error: ${sub.lastError}` : ""}{" "}
                {!sub.active && <span>Notifications paused</span>}
                {session.wallet === sub.ownerWallet && <button className="button outline" type="button"
                  disabled={busy || !canEdit} onClick={() => void setSubscription(sub)}>
                  {sub.active ? "Pause notifications" : "Resume notifications"}
                </button>}
                <button
                  type="button"
                  className="button outline"
                  disabled={busy || !canEdit || session.wallet !== sub.ownerWallet}
                  onClick={() => void refreshRepo(sub.repository)}
                >
                  Refresh public evidence
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form className="form" onSubmit={load}>
        <label>
          Look up signed webhook deliveries (owner/repository)
          <input name="repo" maxLength={201} required />
        </label>
        <button className="button outline" disabled={busy}>
          {busy ? "Looking up…" : "Load verified deliveries"}
        </button>
      </form>

      {notice && <p role="status">{notice}</p>}

      {snapshot && (
        <div className="panel">
          <h3>Public snapshot · {snapshot.repository}</h3>
          <p className="muted">
            Verified public visibility at {new Date(snapshot.capturedAt).toLocaleString()} · Issues:{" "}
            {snapshot.issues.length} · Open PRs: {snapshot.pulls.length} · Workflow runs:{" "}
            {snapshot.workflowRuns.length}
          </p>
          {snapshot.pulls.length > 0 && (
            <ul>
              {snapshot.pulls.map((pr) => (
                <li key={pr.number}>
                  <a href={pr.url} target="_blank" rel="noreferrer">
                    PR #{pr.number}: {pr.title}
                  </a>{" "}
                  ({pr.sha ? pr.sha.slice(0, 8) : "head"})
                </li>
              ))}
            </ul>
          )}
          {snapshot.workflowRuns.length > 0 && (
            <ul>
              {snapshot.workflowRuns.map((run) => (
                <li key={run.id}>
                  <a href={run.url} target="_blank" rel="noreferrer">
                    CI {run.name}: {run.conclusion ?? run.status}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {entries &&
        (entries.length ? (
          <ul>
            {entries.map((entry, i) => (
              <li key={entry.time + ":" + i}>
                <a href={entry.resource}>
                  {entry.event.replaceAll("_", " ")} · {entry.action}
                </a>{" "}
                · {new Date(entry.time).toLocaleString()}
              </li>
            ))}
          </ul>
        ) : (
          <p>No verified deliveries have been received.</p>
        ))}
    </section>
  );
}
