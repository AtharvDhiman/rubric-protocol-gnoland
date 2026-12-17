"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Minimize } from "lucide-react";
import styles from "./showcase.module.css";

const chapters = [
  [0, "The brief"], [22, "How escrow works"], [34, "Adena on Onyx"],
  [75, "AI verification"], [94, "Review and voting"], [112, "Mainnet payout"],
  [161, "Proof Explorer"], [182, "Roadmap"],
] as const;

export function Film({ src }: { src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const chapter = useRef(0);
  const panel = useRef<HTMLDetailsElement>(null);
  const runs = useRef({ started: false, waits: 0, stalls: 0, seeks: 0, hidden: 0, pauses: 0 });
  const [stats, setStats] = useState("");
  const [active, setActive] = useState(0);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const attach = useCallback((element: HTMLVideoElement | null) => {
    video.current = element;
    if (element) setCanExpand(document.fullscreenEnabled);
    // Metadata may have arrived before React attached the event handlers.
    if (element && element.readyState >= 1) setReady(true);
  }, []);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    // Let Chrome buffer the opening before Play on fast desktop connections.
    if (matchMedia("(pointer: fine)").matches && !connection?.saveData &&
        (!connection?.effectiveType || connection.effectiveType === "4g")) {
      player.preload = "auto";
    }
    const syncChapter = () => {
      const next = chapters.findLastIndex(([at]) => player.currentTime >= at);
      if (next !== chapter.current) {
        chapter.current = next;
        setActive(next);
      }
    };
    // Both entry points hide the chapter list. Catch up once on exit, even after seeks.
    const displayChanged = () => {
      player.removeEventListener("timeupdate", syncChapter);
      const expanded = !!stage.current && document.fullscreenElement === stage.current;
      if (expanded) player.setAttribute("controlslist", "nofullscreen");
      else player.removeAttribute("controlslist");
      if (expanded || document.fullscreenElement === player || document.hidden) return;
      player.addEventListener("timeupdate", syncChapter);
      syncChapter();
    };
    const visibility = () => {
      if (document.hidden && !player.paused) runs.current.hidden++;
      displayChanged();
    };
    displayChanged();
    document.addEventListener("fullscreenchange", displayChanged);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      player.removeEventListener("timeupdate", syncChapter);
      document.removeEventListener("fullscreenchange", displayChanged);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  async function playFullscreen() {
    const screen = stage.current;
    const player = video.current;
    if (!screen || !player) return;
    try {
      await screen.requestFullscreen();
      // Let the fullscreen layout paint before starting the media clock.
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (document.fullscreenElement !== screen) return;
    } catch {
      // Embedded browsers can deny fullscreen. Keep inline playback available.
      setCanExpand(false);
    }
    player.focus({ preventScroll: true });
    if (player.paused) await player.play().catch(() => player.focus());
  }

  // Read the browser's cumulative counters on demand. No polling, frame callbacks
  // or network reporting while the film is playing.
  function snapshot() {
    const player = video.current;
    if (!player || !panel.current?.open) return;
    const quality = player.getVideoPlaybackQuality?.();
    const counts = runs.current;
    setStats([
      `${player.ended ? "Finished" : "Position"} ${player.currentTime.toFixed(2)} s · ${player.videoWidth} × ${player.videoHeight} · ${player.playbackRate}×`,
      quality ? `${quality.totalVideoFrames} total frames · ${quality.droppedVideoFrames} dropped` : "Frame counters unavailable",
      `Waits ${counts.waits} · Stalls ${counts.stalls} · Pauses ${counts.pauses} · Seeks ${counts.seeks} · Times hidden ${counts.hidden}`,
    ].join("\n"));
  }
  return <>
    <div className={styles.intro}>
      <p>Follow a race engineer’s brief through escrow, evidence checks and payment. Then inspect a separate bounty paid on mainnet.</p>
      {canExpand && <button className="button primary" disabled={!ready || error} onClick={playFullscreen}>
        <Maximize aria-hidden size={16} /> Play fullscreen
      </button>}
    </div>
    <div className={styles.player}>
      <div ref={stage} className={styles.screen}>
        <video ref={attach} controls playsInline preload="metadata" poster="/showcase/cover.webp"
          onLoadedMetadata={() => setReady(true)}
          onPlaying={() => { runs.current.started = true; }}
          onWaiting={() => { if (runs.current.started) runs.current.waits++; }}
          onStalled={() => { if (runs.current.started) runs.current.stalls++; }}
          onSeeking={() => { runs.current.seeks++; }}
          onPause={e => {
            if (!e.currentTarget.ended) runs.current.pauses++;
            snapshot();
          }}
          onEnded={snapshot}
          aria-label="Rubric Protocol project walkthrough" src={src} onError={() => setError(true)}>
          <track kind="captions" label="English" srcLang="en" src="/showcase/en.vtt" />
          <track kind="subtitles" label="हिन्दी" srcLang="hi" src="/showcase/hi.vtt" />
        </video>
        <button type="button" className={styles.exit} aria-label="Exit fullscreen" onClick={() => void document.exitFullscreen()}>
          <Minimize aria-hidden size={18} />
        </button>
      </div>
      <div className={styles.chapters} role="group" aria-label="Film chapters">
        <h2>Chapters <small>03:24</small></h2>
        {chapters.map(([at, title], i) =>
          <button type="button" key={at} disabled={!ready || error} aria-current={active === i ? "true" : undefined} onClick={() => {
            const player = video.current;
            if (!player) return;
            if (player.currentTime !== at) player.currentTime = at;
            void player.play().catch(() => player.focus());
          }}>
            <small>{Math.floor(at / 60)}:{String(at % 60).padStart(2, "0")}</small>{title}
          </button>)}
      </div>
    </div>
    <details className={styles.stats} ref={panel} onToggle={snapshot}>
      <summary>Playback stats</summary>
      <div>{stats}</div>
      <small>Since this page loaded. Updated on opening, pause and finish.</small>
    </details>
    {error && <p role="alert">Playback unavailable. <a href="/showcase/transcript.txt">Read the transcript</a> or download the MP4 below.</p>}
  </>;
}
