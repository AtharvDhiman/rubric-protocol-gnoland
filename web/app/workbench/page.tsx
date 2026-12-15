"use client";

import { useRealmPaths } from "@/lib/use-realm-paths";
import { assertRouteNetwork } from "@/lib/realm-paths";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DashboardHeader } from "@/components/DashboardHeader";
import { useCreationPrefix } from "@/components/BountyDestination";
import { WorkbenchActivity } from "@/components/WorkbenchActivity";
import { DraftVersions } from "@/components/DraftVersions";
import { PrivateDraftReview } from "@/components/PrivateDraftReview";
import { idPattern, matchesRubric, parseRubric, taskSchema } from "@/lib/circuit";
import { categories, type Rubric } from "@/lib/hash";
import { auditDraft, rubricQuality, suggestCriteria, workbenchDraftKey } from "@/lib/workbench";

// The HTML can arrive before the event handlers. Don't accept a draft that
// the user can see but React hasn't received. Client navigation is ready immediately.
const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export default function Workbench() {
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  const { circuitApi, prefix, v24, v25 } = useRealmPaths();
  const creationPrefix = useCreationPrefix(prefix);
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<typeof categories[number]>("Code");
  const [deliverables, setDeliverables] = useState("");
  const [criteria, setCriteria] = useState("");
  const [optional, setOptional] = useState("");
  const [message, setMessage] = useState("");
  const [generating, setGenerating] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [comparison, setComparison] = useState<string | null>(null);
  const [issue, setIssue] = useState("");
  const [importing, setImporting] = useState(false);
  const [id, setId] = useState("");
  const [sealed, setSealed] = useState<{ id: string; rubric: Rubric } | null>(null);
  const [pending, setPending] = useState(false);
  const [loadStatus, setLoadStatus] = useState("");
  const [draft, setDraft] = useState("");
  const [reading, setReading] = useState<ReturnType<typeof auditDraft> | null>(null);
  const [previous, setPrevious] = useState<ReturnType<typeof auditDraft> | null>(null);
  const rubric = { title, category, clauses: criteria.split(/\r?\n/).filter(line => line.trim()) };
  const quality = rubricQuality(rubric);

  function editCriterion(index: number, offset?: number) {
    const rows = [...rubric.clauses];
    if (offset === undefined) rows.splice(index, 1);
    else {
      const next = index + offset;
      if (next < 0 || next >= rows.length) return;
      [rows[index], rows[next]] = [rows[next], rows[index]];
    }
    setComparison(criteria);
    setCriteria(rows.join("\n"));
  }

  function exportAudit() {
    if (!sealed || !reading) return;
    const report = { version: 1, bounty: sealed.id, privacy: "private", assessedAt: new Date().toISOString(),
      findings: reading, previous, textIncluded: false };
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `rubric-audit-${sealed.id}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importIssue() {
    setImporting(true);
    setMessage("");
    try {
      const response = await fetch("/api/v2/github/issue?" + new URLSearchParams({ url: issue.trim() }), {
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setComparison(criteria || null);
      setTitle(data.issue.title);
      setDeliverables(data.issue.description);
      setCriteria("GitHub merged pull request: " + data.issue.repository +
        "\nGitHub closes issue: " + data.issue.repository + "#" + data.issue.number);
      setMessage("Public issue imported. Check that the proposed clauses reflect the actual work.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The issue could not be imported.");
    } finally {
      setImporting(false);
    }
  }

  async function generate() {
    setGenerating(true);
    setMessage("");
    try {
      const response = await fetch("/api/v2/rubric", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(18000),
        body: JSON.stringify({ title, category, deliverables, currentCriteria: criteria, consent }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setComparison(criteria || null);
      setTitle(result.title);
      setCriteria(result.criteria.join("\n"));
      setSuggestions(result.suggestions);
      setMessage("Gemini draft ready for your review.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gemini suggestions are unavailable.");
    } finally {
      setGenerating(false);
    }
  }

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!idPattern.test(id)) { setLoadStatus("Enter a valid bounty ID."); return; }
    setPending(true);
    setSealed(null);
    setReading(null);
    setPrevious(null);
    try {
      const response = await fetch(circuitApi + "?id=" + id, { signal: AbortSignal.timeout(12000), cache: "no-store" });
      const data = await response.json();
      assertRouteNetwork(data.network, v24, v25);
      const task = taskSchema.safeParse(data.task);
      const evidence = parseRubric(data.task?.rubric);
      if (!response.ok || !task.success || task.data.id !== id || !evidence || !matchesRubric(task.data, evidence))
        throw new Error("The sealed rubric is unavailable.");
      setSealed({ id, rubric: evidence });
      setLoadStatus("Sealed criteria loaded and matched to the realm commitment.");
    } catch {
      setLoadStatus("Unable to load matching sealed criteria. Check the bounty ID and try again.");
    } finally {
      setPending(false);
    }
  }

  return <div className="wrap dashboard">
    <DashboardHeader label="Creator and worker tools" title="CIRCUIT WORKBENCH"
      description="Prepare clear criteria and privately check work against a sealed agreement." />
    <div className="task-detail" aria-busy={!ready}>
      <section className="panel form">
        <h2>Circuit Builder</h2>
        <label>Public GitHub issue URL<input disabled={!ready} type="url" value={issue} onChange={e => setIssue(e.target.value)} maxLength={250} /></label>
        <button type="button" className="button outline" disabled={!issue.trim() || importing} onClick={() => void importIssue()}>
          {importing ? "Importing…" : "Import issue as draft"}
        </button>
        <label>Task title<input disabled={!ready} value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></label>
        <label>Category<select disabled={!ready} value={category} onChange={e => setCategory(e.target.value as typeof category)}>
          {categories.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Expected deliverables, one per line<textarea disabled={!ready} value={deliverables} onChange={e => setDeliverables(e.target.value)} maxLength={1400} /></label>
        <button type="button" className="button outline" disabled={!deliverables.trim()} onClick={() => {
          setCriteria(suggestCriteria(deliverables).join("\n"));
        }}>Draft from deliverables</button>
        <label><input disabled={!ready} type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Send my title, deliverables and current criteria to Gemini for suggestions.</label>
        <button type="button" className="button outline" disabled={!consent || deliverables.trim().length < 8 || generating}
          onClick={() => void generate()}>{generating ? "Generating…" : "Suggest with Gemini"}</button>
        <label>Editable criteria, one per line<textarea disabled={!ready} rows={6} value={criteria} onChange={e => setCriteria(e.target.value)} maxLength={2300} /></label>
        <div className="badge-row">
          <span className="muted">Insert v2 evidence rule:</span>
          {[
            ["JSON schema", "JSON schema: / keys status,version"],
            ["JSON type", "JSON type: /results array"],
            ["CSV missing", "CSV missing: id == 0"],
            ["CSV aggregate", "CSV aggregate: score mean >= 75"],
            ["GitHub PR", "GitHub merged pull request: owner/repo"],
            ["Gno pkg", "Gno live package: gno.land/r/demo/pkg"],
          ].map(([label, rule]) => (
            <button
              key={label}
              type="button"
              className="button outline"
              onClick={() => setCriteria((prev) => (prev.trim() ? `${prev.trim()}\n${rule}` : rule))}
            >
              + {label}
            </button>
          ))}
        </div>
        {rubric.clauses.length > 0 && <details><summary>Reorder or remove criteria</summary>
          <ol>{rubric.clauses.map((line, index) => <li key={index}>
            <p>{line} · {quality.requirements[index]?.adapter}</p>
            <button type="button" className="button outline" onClick={() => editCriterion(index, -1)} disabled={index === 0}>Move criterion {index + 1} up</button>
            <button type="button" className="button outline" onClick={() => editCriterion(index, 1)} disabled={index === rubric.clauses.length - 1}>Move criterion {index + 1} down</button>
            <button type="button" className="button outline" onClick={() => editCriterion(index)}>Remove criterion {index + 1}</button>
          </li>)}</ol>
        </details>}
        <label>Optional draft notes, milestones and suggested weights<textarea disabled={!ready} rows={2} value={optional}
          onChange={e => setOptional(e.target.value)} maxLength={1400} /></label>
        <p>The funded bounty seals the mandatory criteria above. Optional draft notes stay in Workbench.</p>
        <DraftVersions storageKey={"rubric-builder" + prefix} current={JSON.stringify({ title, category, deliverables, criteria, optional })}
          label="Rubric draft" apply={text => {
            const version = JSON.parse(text);
            if (!version || typeof version.title !== "string" || !categories.includes(version.category) ||
              typeof version.deliverables !== "string" || typeof version.criteria !== "string" || typeof version.optional !== "string")
              throw new Error("Draft format is invalid.");
            setComparison(criteria);
            setTitle(version.title.slice(0, 120));
            setCategory(version.category);
            setDeliverables(version.deliverables.slice(0, 1400));
            setCriteria(version.criteria.slice(0, 2300));
            setOptional(version.optional.slice(0, 1400));
          }} />
        {comparison && <details><summary>Compare drafts</summary>
          <div className="dash-grid"><div><strong>Previous</strong><pre>{comparison}</pre></div><div><strong>Current</strong><pre>{criteria}</pre></div></div>
        </details>}
        {suggestions.length > 0 && <details open><summary>Suggested evidence and tests</summary>
          <ul>{suggestions.map((text, index) => <li key={index}>{text}</li>)}</ul></details>}
        <p>Quality checklist {quality.score === null ? "awaiting valid criteria" : quality.score + "% clear of flagged wording"}</p>
        {[...quality.errors, ...quality.requirements.flatMap(row => row.issues.map(text => "Criterion " + (row.index + 1) + ". " + text))]
          .map((text, index) => <p key={index}>{text}</p>)}
        <button type="button" className="button primary" disabled={quality.errors.length > 0} onClick={() => {
          const parsed = parseRubric(rubric);
          if (!parsed) return;
          try {
            sessionStorage.setItem(workbenchDraftKey + creationPrefix, JSON.stringify(parsed));
            router.push(creationPrefix + "/circuit?view=create");
          } catch {
            setMessage("Draft transfer is unavailable in this browser. You can copy the criteria into the create form.");
          }
        }}>Review in bounty form</button>
        {creationPrefix !== prefix && <p>New drafts open on Onyx V25. Select Load workbench draft there to review your criteria.</p>}
        <p role="status">{message}</p>
      </section>
      <section className="panel form">
        <h2>Race Engineer</h2>
        <p>Local draft checks are private and advisory.</p>
        <form className="form" onSubmit={load}>
          <label>Bounty ID<input value={id} onChange={e => {
            setId(e.target.value.trim()); setSealed(null); setReading(null); setPrevious(null); setLoadStatus("");
          }} maxLength={32} disabled={!ready || pending} /></label>
          <button type="submit" className="button outline" disabled={pending || !id}>{pending ? "Loading…" : "Load sealed criteria"}</button>
        </form>
        <p role="status">{loadStatus}</p>
        {sealed && <>
          <h3>{sealed.rubric.title}</h3>
          <ol>{sealed.rubric.clauses.map((clause, index) => <li key={index}>{clause}</li>)}</ol>
          <label>Private draft<textarea rows={6} value={draft} onChange={e => setDraft(e.target.value)} maxLength={16000} /></label>
          <DraftVersions key={sealed.id} storageKey={"work-" + sealed.id + prefix} label="Evidence draft" current={draft}
            apply={text => { setDraft(text.slice(0, 16000)); setPrevious(reading); setReading(auditDraft(sealed.rubric, text.slice(0, 16000))); }} />
          <label>Load a text, JSON or CSV draft from this device<input type="file" accept=".txt,.json,.csv" onChange={async event => {
            const file = event.target.files?.[0];
            if (!file) return;
            if (file.size > 64_000) { setLoadStatus("Choose a text file under 64 KB."); return; }
            try {
              const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
              if (text.length > 16000) throw new Error("Keep evidence under 16,000 characters.");
              setDraft(text);
              setPrevious(reading);
              setReading(auditDraft(sealed.rubric, text));
              setLoadStatus("Draft checked locally.");
            } catch (error) { setLoadStatus(error instanceof Error ? error.message : "The file could not be read."); }
          }} /></label>
          <Link href={prefix + "/evidence"}>Inspect document and image attachments in Evidence Lab</Link>
          <button type="button" className="button primary" disabled={!draft.trim()} onClick={() => {
            setPrevious(reading);
            setReading(auditDraft(sealed.rubric, draft));
          }}>Check draft locally</button>
          {reading && <>
            <p role="status">{reading.filter(row => row.status === "pass").length} of {reading.length} checks passed locally.</p>
            <ol>{reading.map((row, index) => <li key={row.index}>
              <strong>{row.status}</strong> · {row.reason}
              {previous && previous[index].status !== row.status && <> Previously {previous[index].status}.</>}
            </li>)}</ol>
            <button type="button" className="button outline" onClick={exportAudit}>Download audit report</button>
          </>}
          <PrivateDraftReview key={"semantic-" + sealed.id} id={sealed.id} draft={draft} />
          <Link href={prefix + "/circuit?id=" + sealed.id}>Open live bounty</Link>
        </>}
      </section>
    </div>
    <WorkbenchActivity />
  </div>;
}
