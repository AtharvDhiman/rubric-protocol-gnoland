import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, FileSpreadsheet, Flag, Headphones, Play } from "lucide-react";
import { racingTemplates } from "@/lib/templates";
import styles from "./LaunchGrid.module.css";

const icons = { "pit-wall": Headphones, "lap-times": FileSpreadsheet, stewards: Flag };

export type DriveMode = "idle" | "running" | { lights: number };

type LaunchGridProps = {
  circuit: string;
  mode: DriveMode;
  onLaunch: () => void;
};

export function LaunchGrid({ circuit, mode, onLaunch }: LaunchGridProps) {
  const lights = typeof mode === "object" ? mode.lights : 0;
  const phase = typeof mode === "object" ? "starting" : mode;

  return (
    <section className={styles.section} id="lights-out" aria-labelledby="start-title">
      <div className={`wrap ${styles.grid}`}>
        <div className={styles.pole}>
          <div className="eyebrow"><Flag size={16} aria-hidden /> Formula car · Starting grid</div>
          <h2 id="start-title">LIGHTS <em>OUT.</em></h2>
          <Image src="/formula-07.webp" width={1774} height={887}
            sizes="(max-width: 800px) 90vw, (max-width: 1440px) 48vw, 660px" alt="Carbon black and lime number 07 Formula race car" />
        </div>
        <div className={styles.station} data-phase={phase}>
          <p className={styles.instructions} id="start-instructions">
            Tap Launch once. When the lights go out, Auto drive takes you through all seven sectors.
          </p>
          <div className={styles.gantry} aria-hidden>
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} data-lit={i <= lights}><i /><i /></div>
            ))}
          </div>
          <div className={styles.signal} role="status" aria-atomic="true">
            {phase === "idle" ? "Ready on the grid" : phase === "starting" ? "Starting sequence" : "Lights out · Go!"}
          </div>
          <button type="button" className={styles.launch} data-launch aria-describedby="start-instructions"
            aria-disabled={mode !== "idle"} onClick={onLaunch}>
            <Play size={16} fill="currentColor" aria-hidden />
            {phase === "idle" ? "Launch" : phase === "starting" ? "Launching…" : "Auto drive active"}
          </button>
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
