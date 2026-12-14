"use client";

import { useState } from "react";

type Snapshot = { at: number; text: string };

export function DraftVersions({
  storageKey, current, apply, label,
}: { storageKey: string; current: string; apply: (text: string) => void; label: string }) {
  const key = "rubric.drafts." + storageKey;
  const [items, setItems] = useState<Snapshot[]>([]);
  const [message, setMessage] = useState("");

  function read() {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.slice(0, 6).filter((item): item is Snapshot =>
      item && Number.isSafeInteger(item.at) && item.at > 0 && typeof item.text === "string" && item.text.length <= 20000) : [];
  }

  function save() {
    try {
      const entries = read();
      if (!current.trim() || current.length > 20000) throw new Error("Enter a draft under 20,000 characters.");
      const next = [{ at: Date.now(), text: current }, ...entries.filter(item => item.text !== current)].slice(0, 6);
      localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      setMessage("Version saved on this device.");
    } catch {
      setMessage("This browser could not save the draft.");
    }
  }

  return <details onToggle={event => {
    if (event.currentTarget.open) {
      try { setItems(read()); } catch { setMessage("Saved versions are unavailable."); }
    }
  }}>
    <summary>{label} versions</summary>
    <p>Save up to six versions in this browser. Saved drafts are visible to anyone using this browser profile.</p>
    <button type="button" className="button outline" disabled={!current.trim()} onClick={save}>Save current version</button>
    {items.length > 0 && <ol>{items.map((entry, index) => <li key={entry.at + ":" + index}>
      <time dateTime={new Date(entry.at).toISOString()}>{new Date(entry.at).toLocaleString()}</time>
      <button type="button" className="button outline" onClick={() => {
        try { apply(entry.text); setMessage("Version loaded."); } catch { setMessage("This saved draft could not be loaded."); }
      }}>Load version {items.length - index}</button>
    </li>)}</ol>}
    <p role="status">{message}</p>
  </details>;
}
