"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight, Bell, Blocks, Bot, Code2, CornerDownLeft, Fingerprint,
  Gauge, LayoutGrid, Plus, Radio, ScanLine, Search, ShieldCheck, Timer, TriangleAlert,
  Trophy, Users, Workflow, X, type LucideIcon,
} from "lucide-react";
import { proofSearchValue } from "@/lib/proof-search";
import { scopedHref } from "@/lib/public-demo";
import { useCreationPrefix } from "./BountyDestination";
import styles from "./CircuitSearch.module.css";

const destinations = [
  ["New bounty", "/circuit?view=create", "create fund seal criteria", Plus],
  ["Bounty board", "/circuit", "browse jobs work rewards", LayoutGrid],
  ["Proof Explorer", "/proof", "receipts payouts verify transaction", Fingerprint],
  ["Workbench", "/workbench", "draft rubric", Blocks],
  ["Workflows", "/workflows", "milestones automation revisions", Workflow],
  ["Telemetry", "/telemetry", "metrics dashboard", Gauge],
  ["Agent Garage", "/garage", "ai marketplace", Bot],
  ["Team Garage", "/teams", "dao organization", Users],
  ["Evidence Lab", "/evidence", "hash files", ScanLine],
  ["Activity", "/activity", "notifications", Bell],
  ["Podium", "/podium", "leaderboard", Trophy],
  ["Developer Hub", "/developers", "api sdk", Code2],
  ["Safety Car", "/safety-car", "fraud risk", TriangleAlert],
  ["Pit Wall", "/pit-wall", "reviewers", Radio],
  ["Verifiers", "/verifiers", "monitor", ShieldCheck],
  ["Lights out", "/#lights-out", "launch formula car race start auto drive racing templates", Timer],
] as const;

export function CircuitSearch({ prefix, onVisit }: { prefix: string; onVisit: () => void }) {
  const router = useRouter();
  const creationPrefix = useCreationPrefix(prefix);
  const list = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const term = proofSearchValue(query);
  const matches: { title: string; href: string; icon: LucideIcon }[] = destinations
    .filter(([, target]) => prefix !== "/mainnet" || /^\/(circuit|proof|workflows)(\?|$)/.test(target))
    .filter(([title, , tags]) => (title + " " + tags).toLowerCase().includes(term.toLowerCase()))
    .map(([title, target, , icon]) => ({
      title, href: scopedHref(target === "/circuit?view=create" ? creationPrefix : prefix, target), icon,
    }));
  if (term) matches.push({
    title: "Search proofs for “" + term + "”",
    href: prefix + "/proof?search=" + encodeURIComponent(term),
    icon: Search,
  });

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
    onVisit();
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
          <div className={styles.scope}>
            {term ? "Results" : "Quick links"}
            <span>{prefix === "/mainnet" ? "Mainnet" : prefix ? "Onyx " + prefix.slice(1).toUpperCase() : "Proof Circuit"}</span>
          </div>
          <ul id={list} role="listbox" aria-label="Destinations">
            {matches.map(({ title, href, icon: Icon }, index) => (
              <li id={list + "-" + index} key={href} role="option" aria-selected={active === index}
                onMouseMove={() => setActive(index)} onClick={() => visit(index)}>
                <Icon size={18} aria-hidden />
                <span>{title}</span>
                {active === index ? <CornerDownLeft size={17} aria-hidden /> : <ArrowUpRight size={16} aria-hidden />}
              </li>
            ))}
          </ul>
          <div className={styles.tips}>
            <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
            <span><kbd>Enter</kbd> Open</span>
            <span><kbd>Esc</kbd> Close</span>
          </div>
        </div>
      </dialog>
    </>
  );
}
