import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Check, ChevronDown, FileInput, Flag, PencilLine } from "lucide-react";
import type { bountyQuote } from "@/lib/bounty-preflight";
import { gnot, parseRubric, type RealmConfig } from "@/lib/circuit";
import { categories, MAX_CLAUSES, MAX_CLAUSE_LENGTH, MAX_TITLE_LENGTH, normalizeText } from "@/lib/hash";
import { inspectionKind } from "@/lib/requirement-analysis";
import { racingTemplates, templateFields, templates } from "@/lib/templates";
import { criterionKind } from "@/lib/v2-evidence";
import { workbenchDraftKey } from "@/lib/workbench";
import preflight from "./BountyPreflight.module.css";
import styles from "./BountyDraft.module.css";

type Draft = {
  title: string;
  category: string;
  clauses: string;
  amount: string;
  deadline: string;
  challenge: boolean;
};

type Props = {
  draft: Draft;
  setDraft: (value: Draft) => void;
  setNotice: (message: string) => void;
  prefix: string;
  config: RealmConfig;
  quote: ReturnType<typeof bountyQuote>;
  serverTime: number;
};

const labels = {
  literal: "Literal", semantic: "Semantic", github: "GitHub", gno: "Gno", json: "JSON", csv: "CSV",
};

const choices = [...racingTemplates, ...templates];

// Textarea selections use offsets in the original draft, before normalization.
function draftLines(text: string) {
  return Array.from(text.replace(/\r\n?/g, "\n").matchAll(/[^\n]+/g))
    .filter(([line]) => line.trim())
    .map(match => ({ raw: match[0], start: match.index, clause: normalizeText(match[0]) }));
}

function focusField(form: HTMLFormElement | null, field: string) {
  const control = form?.elements.namedItem(field);
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: "center" });
    return control;
  }
}

function CriteriaBreakdown({ lines }: { lines: ReturnType<typeof draftLines> }) {
  if (!lines.length || lines.length > MAX_CLAUSES) return null;
  const entries = lines.map(({ clause, ...line }) => ({
    ...line, clause, kind: inspectionKind(clause) ? "Reviewer" : labels[criterionKind(clause)],
  }));
  const counts = new Map<string, number>();
  for (const { kind } of entries) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return (
    <details className={styles.breakdown}>
      <summary>
        <span>Check types</span>
        <strong>{Array.from(counts, ([kind, count]) => `${count} ${kind}`).join(" · ")}</strong>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      {entries.map(({ start, raw, clause, kind }, index) => (
        <button key={start} type="button" aria-label={`Edit criterion ${index + 1}, ${kind}. ${clause}`}
          onClick={event => {
            const textarea = focusField(event.currentTarget.form, "clauses");
            if (textarea instanceof HTMLTextAreaElement) textarea.setSelectionRange(start, start + raw.length);
          }}>
          <b>{index + 1} / {kind}</b>
          <span>{clause}</span>
          <PencilLine size={15} aria-hidden="true" />
        </button>
      ))}
    </details>
  );
}

export function BountyDraft({ draft, setDraft, prefix, setNotice, config, quote, serverTime }: Props) {
  const [replacement, setReplacement] = useState<string | null>(null);
  const current = choices.find(template => template.title === draft.title && template.clauses.join("\n") === draft.clauses);
  const custom = !current && !!(draft.title || draft.clauses);
  function applyTemplate(name: string, fillBlanks = false) {
    const fields = templateFields(choices.find(item => item.name === name));
    setDraft({
      ...draft,
      title: fillBlanks && draft.title ? draft.title : fields.title,
      clauses: fillBlanks && draft.clauses ? draft.clauses : fields.clauses,
    });
    setReplacement(null);
  }
  const lines = draftLines(draft.clauses);
  const oversized = lines.findIndex(({ clause }) => clause.length > MAX_CLAUSE_LENGTH);
  const criteriaError = lines.length > MAX_CLAUSES ? `Use at most ${MAX_CLAUSES} criteria.`
    : oversized >= 0 ? `Shorten criterion ${oversized + 1} to ${MAX_CLAUSE_LENGTH} characters.`
      : lines.some(line => line.raw.length > 2000) ? "Remove extra spaces from long lines." : "";
  const deadline = Math.floor(new Date(draft.deadline).getTime() / 1000);
  const deadlineValid = deadline > serverTime && deadline <= serverTime + 30 * 86400;
  const titleLength = normalizeText(draft.title).length;
  const fields = [
    { name: "title", label: "Title", done: titleLength > 0 && titleLength <= MAX_TITLE_LENGTH },
    { name: "clauses", label: "Criteria", done: lines.length > 0 && !criteriaError },
    { name: "amount", label: "Reward", done: !!quote.payment },
    { name: "deadline", label: "Deadline", done: deadlineValid },
  ];

  function loadDraft() {
    try {
      const saved = sessionStorage.getItem(workbenchDraftKey + prefix);
      const rubric = saved ? parseRubric(JSON.parse(saved)) : null;
      if (!rubric) { setNotice("No Circuit Builder draft is available in this tab."); return; }
      setReplacement(null);
      setDraft({ ...draft, title: rubric.title, clauses: rubric.clauses.join("\n"), category: rubric.category ?? draft.category });
      setNotice("Draft loaded. Review the criteria and choose the funding details before signing.");
    } catch { setNotice("Unable to read the draft in this tab."); }
  }

  return (
    <div className={`panel form ${styles.editor}`}>
      <div className={styles.heading}>
        <h2>Fund a new task</h2>
        <span role="status">Draft · {fields.filter(field => field.done).length} / {fields.length} fields</span>
      </div>
      <div className={styles.rail} role="group" aria-label="Jump to a draft field">
        {fields.map(({ name, label, done }, index) => (
          <button type="button" key={name} data-complete={done}
            aria-label={`${label}, ${done ? "complete" : "incomplete"}`}
            onClick={event => focusField(event.currentTarget.form, name)}>
            <span aria-hidden="true">{done ? <Check size={14} strokeWidth={3} /> : `0${index + 1}`}</span>
            {label}
          </button>
        ))}
      </div>
      {prefix !== "/mainnet" && <div className={styles.tools}>
        <Link className="button outline" href={prefix + "/workbench"}>
          Circuit Builder <ArrowUpRight size={16} aria-hidden="true" />
        </Link>
        <button type="button" className="button outline" onClick={loadDraft}>
          <FileInput size={16} aria-hidden="true" /> Load workbench draft
        </button>
      </div>}
      <div className="form-row">
        <label>Start from a template
          <select value={replacement ?? current?.name ?? (custom ? "custom" : "")} onChange={event => {
            const name = event.currentTarget.value;
            if (custom && (!name || (draft.title && draft.clauses))) setReplacement(name);
            else applyTemplate(name, custom);
          }}>
            {custom && <option value="custom" disabled>Custom draft</option>}
            <option value="">Blank rubric</option>
            <optgroup label="Motorsport">
              {racingTemplates.map(template => <option key={template.id}>{template.name}</option>)}
            </optgroup>
            <optgroup label="General">
              {templates.map(template => <option key={template.name}>{template.name}</option>)}
            </optgroup>
          </select>
        </label>
        <label>Category
          <select name="category" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>
            {categories.map(c => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      {replacement !== null ? (
        <div className={styles.replace}>
          <span role="status">Replace your edited title and criteria with {replacement || "a blank rubric"}?</span>
          <button type="button" className="button outline" onClick={() => setReplacement(null)}>Keep edits</button>
          <button type="button" className="button primary" onClick={() => applyTemplate(replacement)}>Replace</button>
        </div>
      ) : current && "tip" in current && (
        <div className={styles.brief} role="status">
          <Flag size={18} aria-hidden="true" />
          <span><strong>{current.name}</strong>{current.tip}</span>
        </div>
      )}
      <label>Task title
        <input name="title" required maxLength={MAX_TITLE_LENGTH} placeholder="e.g. Write a Gno.land quickstart"
          value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
      </label>
      <div className={styles.criteria}>
        <label htmlFor="bounty-criteria">Acceptance criteria</label>
        <span className={styles.count} data-error={!!criteriaError}>{lines.length} / {MAX_CLAUSES}</span>
        <small id="bounty-criteria-hint">Use one line per criterion, up to {MAX_CLAUSE_LENGTH} characters. Start with “Contains exact text:” for a literal check. Criteria and evidence are public.</small>
        <textarea name="clauses" id="bounty-criteria" value={draft.clauses} rows={5} required maxLength={2300}
          aria-describedby="bounty-criteria-hint bounty-criteria-error" aria-invalid={!!criteriaError}
          onChange={e => setDraft({ ...draft, clauses: e.target.value })}
          placeholder={prefix === "/mainnet" ? "Explain how to verify a Gno.land receipt.\nInclude the transaction hash."
            : "Explain how to fund an Onyx wallet.\nInclude a complete example command."} />
        <small id="bounty-criteria-error" role="status" className={styles.warning}>{criteriaError}</small>
        <CriteriaBreakdown lines={lines} />
      </div>
      <div className={`form-row ${styles.terms}`}>
        <label>
          Bounty (GNOT)
          <input name="amount" required inputMode="decimal" placeholder={quote.placeholder}
            value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })}
            aria-describedby="bounty-amount-hint" aria-invalid={!!quote.error} />
          <small id="bounty-amount-hint" className={quote.error ? styles.warning : undefined}>
            {quote.error || `Maximum ${gnot(config.maxBounty)} GNOT`}
          </small>
        </label>
        <label>
          Work deadline
          <input name="deadline" type="datetime-local" required value={draft.deadline}
            aria-describedby="bounty-deadline-hint" aria-invalid={!!draft.deadline && !deadlineValid}
            onChange={e => setDraft({ ...draft, deadline: e.target.value })} />
          <small id="bounty-deadline-hint" className={draft.deadline && !deadlineValid ? styles.warning : undefined}>
            {draft.deadline && !deadlineValid ? "Choose a future time within 30 days." : "Local time · within 30 days"}
          </small>
        </label>
      </div>
      {prefix !== "/mainnet" && config.challengeWindow && (
        <label className={`${preflight.challenge} ${styles.challenge}`}>
          <input type="checkbox" name="challenge" checked={draft.challenge}
            onChange={e => setDraft({ ...draft, challenge: e.target.checked })} /> Allow one challenge to an automated verdict
          <small>Escrow stays locked for {config.challengeWindow / 3600} hours after the proposal.</small>
        </label>
      )}
    </div>
  );
}
