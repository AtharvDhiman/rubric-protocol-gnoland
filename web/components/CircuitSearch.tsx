"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CornerDownLeft, Search, X } from "lucide-react";
import { proofSearchValue } from "@/lib/proof-search";
import styles from "./CircuitSearch.module.css";

const destinations = [
  ["New bounty", "/circuit?view=create", "create fund seal criteria"],
  ["Bounty board", "/circuit", "browse jobs work rewards"],
  ["Proof Explorer", "/proof", "receipts payouts verify transaction"],
  ["Workbench", "/workbench", "draft rubric"],
  ["Workflows", "/workflows", "milestones automation revisions"],
  ["Telemetry", "/telemetry", "metrics dashboard"],
  ["Agent Garage", "/garage", "ai marketplace"],
  ["Team Garage", "/teams", "dao organization"],
  ["Evidence Lab", "/evidence", "hash files"],
  ["Activity", "/activity", "notifications"],
  ["Podium", "/podium", "leaderboard"],
  ["Developer Hub", "/developers", "api sdk"],
  ["Safety Car", "/safety-car", "fraud risk"],
  ["Pit Wall", "/pit-wall", "reviewers"],
  ["Verifiers", "/verifiers", "monitor"],
] as const;

export function CircuitSearch({ prefix }: { prefix: string }) {
  const router = useRouter();
  const list = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const term = proofSearchValue(query);
  const matches: { title: string; href: string }[] = destinations
    .filter(([title, , tags]) => (title + " " + tags).toLowerCase().includes(term.toLowerCase()))
    .map(([title, target]) => ({ title, href: prefix + target }));
  if (term) matches.push({ title: "Search proofs for “" + term + "”", href: prefix + "/proof?search=" + encodeURIComponent(term) });

  function show() {
    setActive(0);
    setQuery("");
    modal.current?.showModal();
    input.current?.focus();
    modal.current?.querySelector("ul")?.scrollTo(0, 0);
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      if (modal.current?.open) modal.current.close();
      else show();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function visit(index: number) {
    modal.current?.close();
    router.push(matches[index].href);
  }

  return (
    <>
      <button className={styles.trigger} type="button" onClick={show}
        aria-label="Search tools and proofs" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k">
        <Search size={18} aria-hidden /><kbd>Ctrl K</kbd>
      </button>
      <dialog ref={modal} className={styles.modal} aria-label="Search tools and proofs"
        onClick={event => { if (event.target === event.currentTarget) modal.current?.close(); }}>
        <div className={styles.body}>
          <div className={styles.field}>
            <Search size={21} aria-hidden />
            <input ref={input} autoComplete="off" spellCheck={false} role="combobox" maxLength={120}
              aria-label="Search tools, bounty IDs or transactions" aria-expanded="true" aria-controls={list}
              aria-autocomplete="list" aria-activedescendant={list + "-" + active}
              placeholder="Find a tool, bounty ID or transaction" value={query}
              onChange={event => {
                setActive(0);
                setQuery(event.target.value);
                modal.current?.querySelector("ul")?.scrollTo(0, 0);
              }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  visit(active);
                }
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const next = (active + matches.length + (event.key === "ArrowDown" ? 1 : -1)) % matches.length;
                setActive(next);
                document.getElementById(list + "-" + next)?.scrollIntoView({ block: "nearest", behavior: "instant" });
              }} />
            <button type="button" aria-label="Close search" onClick={() => modal.current?.close()}><X size={19} /></button>
          </div>
          <div className={styles.scope}>{prefix ? "Onyx V24" : "Proof Circuit"} / {term ? "Results" : "Quick links"}</div>
          <ul id={list} role="listbox" aria-label="Destinations">
            {matches.map(({ title, href }, index) => (
              <li id={list + "-" + index} key={href} role="option" aria-selected={active === index}
                onMouseMove={() => setActive(index)} onClick={() => visit(index)}>
                <span>{title}</span>
                {active === index ? <CornerDownLeft size={17} aria-hidden /> : <ArrowUpRight size={16} aria-hidden />}
              </li>
            ))}
          </ul>
          <div className={styles.tips}>↑ ↓ &nbsp; Navigate &nbsp; · &nbsp; Enter &nbsp; Open &nbsp; · &nbsp; Esc &nbsp; Close</div>
        </div>
      </dialog>
    </>
  );
}
