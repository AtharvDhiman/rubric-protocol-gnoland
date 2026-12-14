"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DashboardHeader } from "@/components/DashboardHeader";
import { WorkbenchActivity } from "@/components/WorkbenchActivity";
import { idPattern, matchesRubric, parseRubric, taskSchema } from "@/lib/circuit";
import { categories, type Rubric } from "@/lib/hash";
import { auditDraft, rubricQuality, suggestCriteria, workbenchDraftKey } from "@/lib/workbench";

export default function Workbench() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<typeof categories[number]>("Code");
  const [deliverables, setDeliverables] = useState("");
  const [criteria, setCriteria] = useState("");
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
      const response = await fetch("/api/circuit?id=" + id, { signal: AbortSignal.timeout(12000), cache: "no-store" });
      const data = await response.json();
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
    <div className="task-detail">
      <section className="panel form">
        <h2>Circuit Builder</h2>
        <label>Public GitHub issue URL<input type="url" value={issue} onChange={e => setIssue(e.target.value)} maxLength={250} /></label>
        <button type="button" className="button outline" disabled={!issue.trim() || importing} onClick={() => void importIssue()}>
          {importing ? "Importing…" : "Import issue as draft"}
        </button>
        <label>Task title<input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></label>
        <label>Category<select value={category} onChange={e => setCategory(e.target.value as typeof category)}>
          {categories.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Expected deliverables, one per line<textarea value={deliverables} onChange={e => setDeliverables(e.target.value)} maxLength={1400} /></label>
        <button type="button" className="button outline" disabled={!deliverables.trim()} onClick={() => {
          setCriteria(suggestCriteria(deliverables).join("\n"));
        }}>Draft from deliverables</button>
        <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Send my title, deliverables and current criteria to Gemini for suggestions.</label>
        <button type="button" className="button outline" disabled={!consent || deliverables.trim().length < 8 || generating}
          onClick={() => void generate()}>{generating ? "Generating…" : "Suggest with Gemini"}</button>
        <label>Editable criteria, one per line<textarea rows={6} value={criteria} onChange={e => setCriteria(e.target.value)} maxLength={2300} /></label>
        {comparison && <details><summary>Previous draft</summary><pre>{comparison}</pre></details>}
        {suggestions.length > 0 && <details open><summary>Suggested evidence and tests</summary>
          <ul>{suggestions.map((text, index) => <li key={index}>{text}</li>)}</ul></details>}
        <p>Quality checklist {quality.score === null ? "awaiting valid criteria" : quality.score + "% clear of flagged wording"}</p>
        {[...quality.errors, ...quality.requirements.flatMap(row => row.issues.map(text => "Criterion " + (row.index + 1) + ". " + text))]
          .map((text, index) => <p key={index}>{text}</p>)}
        <button type="button" className="button primary" disabled={quality.errors.length > 0} onClick={() => {
          const parsed = parseRubric(rubric);
          if (!parsed) return;
          try {
            sessionStorage.setItem(workbenchDraftKey, JSON.stringify(parsed));
            router.push("/circuit?view=create");
          } catch {
            setMessage("Draft transfer is unavailable in this browser. You can copy the criteria into the create form.");
          }
        }}>Review in bounty form</button>
        <p role="status">{message}</p>
      </section>
      <section className="panel form">
        <h2>Race Engineer</h2>
        <p>Draft checks run in this browser. They do not send your work to Gemini or determine payment.</p>
        <form className="form" onSubmit={load}>
          <label>Bounty ID<input value={id} onChange={e => {
            setId(e.target.value.trim()); setSealed(null); setReading(null); setPrevious(null); setLoadStatus("");
          }} maxLength={32} disabled={pending} /></label>
          <button type="submit" className="button outline" disabled={pending || !id}>{pending ? "Loading…" : "Load sealed criteria"}</button>
        </form>
        <p role="status">{loadStatus}</p>
        {sealed && <>
          <h3>{sealed.rubric.title}</h3>
          <ol>{sealed.rubric.clauses.map((clause, index) => <li key={index}>{clause}</li>)}</ol>
          <label>Private draft<textarea rows={6} value={draft} onChange={e => setDraft(e.target.value)} maxLength={16000} /></label>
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
          </>}
          <Link href={"/circuit?id=" + sealed.id}>Open live bounty</Link>
        </>}
      </section>
    </div>
    <WorkbenchActivity />
  </div>;
}
