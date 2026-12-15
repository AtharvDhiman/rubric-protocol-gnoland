"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, FileSpreadsheet, Flag, Headphones, Play, RotateCcw, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { racingTemplates } from "@/lib/templates";
import { EngineToggle, type Engine } from "./EngineSound";
import styles from "./StartPractice.module.css";

const icons = { "pit-wall": Headphones, "lap-times": FileSpreadsheet, stewards: Flag };

const bestKey = "rubric.start-practice.best-ms";
const timeLimit = 10_000;

type Start =
  | { phase: "idle" | "early" | "expired" | "cancelled" }
  | { phase: "waiting"; lights: number }
  | { phase: "go"; start: number }
  | { phase: "finished"; ms: number; record: boolean };

function readBest() {
  try {
    const stored = Number(localStorage.getItem(bestKey));
    if (Number.isInteger(stored) && stored > 0 && stored <= timeLimit) return stored;
  } catch { /* Practice still works with storage disabled. */ }
  return null;
}

function status(run: Start) {
  switch (run.phase) {
    case "idle": return "Ready on the grid";
    case "waiting": return "Wait for lights out";
    case "go": return "Go!";
    case "early": return "Jump start! Wait until all five go dark.";
    case "cancelled": return "Start cancelled";
    case "expired": return "Time’s up. Try again.";
    case "finished": return run.ms + " ms" + (run.record ? " · Personal best" : " · Clean start");
  }
}

type PracticeProps = {
  circuit: string;
  engine: Engine;
  onLaunch: () => void;
  starting: boolean;
};

export function StartPractice({ circuit, onLaunch, starting, engine }: PracticeProps) {
  const [run, setRun] = useState<Start>({ phase: "idle" });
  const [best, setBest] = useState<number | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const down = useRef<number | null>(null);
  const active = run.phase === "waiting" || run.phase === "go";

  useEffect(() => {
    const frame = requestAnimationFrame(() => setBest(readBest()));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!active) return;
    function cancel() {
      setRun({ phase: "cancelled" });
    }
    function visibility() {
      if (document.hidden) cancel();
    }
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [active]);

  useEffect(() => {
    if (run.phase === "go") {
      const end = window.setTimeout(() => setRun({ phase: "expired" }), timeLimit);
      return () => clearTimeout(end);
    }
    if (run.phase !== "waiting") return;
    const { lights } = run;
    let frame = 0;
    const tick = window.setTimeout(() => {
      if (lights < 5) {
        setRun({ phase: "waiting", lights: lights + 1 });
      } else {
        // Start the clock on the frame that extinguishes the lights, even if a timer ran late.
        frame = requestAnimationFrame(() => {
          flushSync(() => setRun({ phase: "go", start: performance.now() }));
        });
      }
    }, lights < 5 ? 650 : 800 + Math.random() * 2000);
    return () => {
      clearTimeout(tick);
      cancelAnimationFrame(frame);
    };
  }, [run]);

  function press(at: number) {
    if (!active) {
      engine.prepare();
      setRun({ phase: "waiting", lights: 1 });
    } else if (run.phase === "waiting" || at < run.start) {
      setRun({ phase: "early" });
    } else {
      const ms = Math.max(1, Math.round(at - run.start));
      if (ms > timeLimit) return setRun({ phase: "expired" });
      const previous = Math.min(best ?? Infinity, readBest() ?? Infinity);
      const record = ms < previous;
      setLast(ms);
      setBest(Math.min(previous, ms));
      if (record) {
        try { localStorage.setItem(bestKey, String(ms)); } catch { /* Use session state. */ }
      }
      setRun({ phase: "finished", ms, record });
      onLaunch();
    }
  }

  return (
    <section className={styles.practice} id="lights-out" aria-labelledby="start-title">
      <div className={`wrap ${styles.grid}`}>
        <div className={styles.pole}>
          <div className="eyebrow"><Timer size={16} aria-hidden /> Formula car · Start practice</div>
          <h2 id="start-title">LIGHTS <em>OUT.</em></h2>
          <Image src="/formula-07.webp" width={1774} height={887}
            sizes="(max-width: 800px) 90vw, (max-width: 1440px) 48vw, 660px" alt="Carbon black and lime number 07 Formula race car" />
        </div>
        <div className={styles.station} data-phase={run.phase}>
          <p className={styles.instructions} id="start-instructions">
            Watch the five red lights. The instant they all go dark, tap Launch or press Space.
          </p>
          <div className={styles.gantry} aria-hidden>
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} data-lit={run.phase === "waiting" && i <= run.lights}><i /><i /></div>
            ))}
          </div>
          <div className={styles.signal} role="status" aria-atomic="true">
            {status(run)}{starting && " · Auto drive starting"}
          </div>
          <div className={styles.controls} onBlur={event => {
            if (active && !event.currentTarget.contains(event.relatedTarget)) setRun({ phase: "cancelled" });
          }}>
            <button type="button" className={styles.launch} aria-describedby="start-instructions"
              onKeyDown={e => {
                if (e.key === "Escape" && active) setRun({ phase: "cancelled" });
                if (e.key !== " " && e.key !== "Enter") return;
                e.preventDefault();
                if (!e.repeat) press(e.timeStamp);
              }}
              onPointerDown={e => { if (e.isPrimary) down.current = e.timeStamp; }}
              onPointerCancel={() => { down.current = null; }}
              onClick={e => {
                // Measure the press, but only count it after an intentional click or tap.
                press(e.detail && down.current !== null ? down.current : e.timeStamp);
                down.current = null;
              }}>
              {active ? "Launch" : run.phase === "idle"
                ? <><Play size={16} fill="currentColor" aria-hidden /> Start practice</>
                : <><RotateCcw size={16} aria-hidden /> Try again</>}
            </button>
            <EngineToggle engine={engine} />
          </div>
          <dl className={styles.times}>
            <div><dt>Last</dt><dd>{last === null ? "—" : last + " ms"}</dd></div>
            <div><dt>Best on device</dt><dd>{best === null ? "—" : best + " ms"}</dd></div>
          </dl>
        </div>
        <div className={styles.briefs}>
          <h3>Car racing bounty templates</h3>
          {racingTemplates.map(({ id, name }) => {
            const Icon = icons[id];
            return (
              <Link key={id} href={circuit + "?view=create&template=" + id}>
                <Icon size={18} aria-hidden /> {name} <ArrowUpRight size={16} aria-hidden />
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
