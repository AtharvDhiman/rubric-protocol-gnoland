"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Minimize } from "lucide-react";
import styles from "./showcase.module.css";

const chapters = [
  [0, "The brief"], [22, "How escrow works"], [34, "Adena on Onyx"],
  [75, "AI verification"], [94, "Review and voting"], [112, "Mainnet payout"],
  [161, "Proof Explorer"], [182, "Roadmap"],
] as const;

// A cold start can overlap the browser's fullscreen notice and surface resize.
// Keep the film paused through the starting lights, then give the clean surface
// a short stretch of steady paints. Resuming a chapter skips the lights.
function settleFullscreen(screen: HTMLElement, player: HTMLVideoElement, show: (n: number) => void) {
  const lights = player.currentTime === 0 && !player.ended ? 3000 : 0;
  return new Promise<boolean>(resolve => {
    const start = performance.now();
    let last = start, steady = 0, digit = 0, frame = 0;
    const cancel = () => finish(false);
    const checkScreen = () => {
      if (document.fullscreenElement !== screen || document.hidden) cancel();
    };
    function finish(ready: boolean) {
      cancelAnimationFrame(frame);
      document.removeEventListener("fullscreenchange", checkScreen);
      document.removeEventListener("visibilitychange", checkScreen);
      player.removeEventListener("play", cancel);
      player.removeEventListener("seeking", cancel);
      player.removeEventListener("error", cancel);
      if (digit) show(0);
      resolve(ready);
    }
    function tick(now: number) {
      const elapsed = Math.max(0, now - start);
      const next = Math.max(0, Math.ceil((lights - elapsed) / 1000));
      if (next !== digit) {
        digit = next;
        show(digit);
      }
      steady = now > last && now - last < 24 ? steady + 1 : 0;
      last = now;
      if (elapsed >= lights + 1200 || (elapsed >= lights + 420 && steady >= 7 && player.readyState >= 3)) {
        finish(true);
      } else {
        frame = requestAnimationFrame(tick);
      }
    }
    document.addEventListener("fullscreenchange", checkScreen);
    document.addEventListener("visibilitychange", checkScreen);
    player.addEventListener("play", cancel);
    player.addEventListener("seeking", cancel);
    player.addEventListener("error", cancel);
    frame = requestAnimationFrame(tick);
    checkScreen();
  });
}

export function Film({ src }: { src: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const chapter = useRef(0);
  const panel = useRef<HTMLDetailsElement>(null);
  const runs = useRef({ started: false, waits: 0, stalls: 0, seeks: 0, hidden: 0, pauses: 0 });
  const timing = useRef({ drops: 0, samples: [] as string[], maxGap: 0, refreshes: 0 });
  const [stats, setStats] = useState("");
  const [active, setActive] = useState(0);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const [countdown, setCountdown] = useState(0);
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
    // Sample Chrome's cumulative counter at existing media events. These are
    // detection times, not exact frame numbers. Keep a bounded, local history.
    const recordDrops = () => {
      const count = player.getVideoPlaybackQuality?.().droppedVideoFrames;
      const info = timing.current;
      if (count == null || count <= info.drops) return;
      if (info.samples.length < 10) info.samples.push(`${player.currentTime.toFixed(2)}s (+${count - info.drops})`);
      info.drops = count;
    };
    // Monitor the fullscreen refresh clock independently of video drops.
    // No DOM reads, React updates or allocations inside the animation loop.
    const info = timing.current;
    let frame = 0, previous = 0;
    function refresh(now: number) {
      if (previous) info.maxGap = Math.max(info.maxGap, now - previous);
      info.refreshes++;
      previous = now;
      frame = requestAnimationFrame(refresh);
    }
    const stopClock = () => {
      cancelAnimationFrame(frame);
      previous = frame = 0;
    };
    const syncClock = () => {
      stopClock();
      if (!document.hidden && !player.paused && !player.seeking && document.fullscreenElement &&
          (document.fullscreenElement === stage.current || document.fullscreenElement === player)) {
        frame = requestAnimationFrame(refresh);
      }
    };
    // Both entry points hide the chapter list. Catch up once on exit, even after seeks.
    const displayChanged = () => {
      syncClock();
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
    player.addEventListener("timeupdate", recordDrops);
    player.addEventListener("playing", syncClock);
    player.addEventListener("waiting", stopClock);
    player.addEventListener("seeking", stopClock);
    player.addEventListener("pause", stopClock);
    document.addEventListener("fullscreenchange", displayChanged);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopClock();
      player.removeEventListener("timeupdate", recordDrops);
      player.removeEventListener("playing", syncClock);
      player.removeEventListener("waiting", stopClock);
      player.removeEventListener("seeking", stopClock);
      player.removeEventListener("pause", stopClock);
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
      player.focus({ preventScroll: true });
      if (player.paused && !await settleFullscreen(screen, player, setCountdown)) return;
      if (document.fullscreenElement !== screen || document.hidden || video.current !== player) return;
    } catch {
      // Embedded browsers can deny fullscreen. Keep inline playback available.
      setCanExpand(false);
    }
    if (player.paused) await player.play().catch(() => player.focus());
  }

  // Always display the raw browser counts, including startup and seeks.
  function snapshot() {
    const player = video.current;
    if (!player || !panel.current?.open) return;
    const quality = player.getVideoPlaybackQuality?.();
    const counts = runs.current;
    const info = timing.current;
    setStats([
      `${player.ended ? "Finished" : "Position"} ${player.currentTime.toFixed(2)} s · ${player.videoWidth} × ${player.videoHeight} · ${player.playbackRate}×`,
      quality ? `${quality.totalVideoFrames} total frames · ${quality.droppedVideoFrames} dropped` : "Frame counters unavailable",
      `Waits ${counts.waits} · Stalls ${counts.stalls} · Pauses ${counts.pauses} · Seeks ${counts.seeks} · Times hidden ${counts.hidden}`,
      info.refreshes > 1 && `Longest fullscreen animation interval ${info.maxGap.toFixed(1)} ms`,
      info.samples.length > 0 && `First observed drops near ${info.samples.join(", ")}`,
    ].filter(Boolean).join("\n"));
  }
  return <>
    <div className={styles.intro}>
      <p>Follow a race engineer’s brief through escrow, evidence checks and payment. Then inspect a separate bounty paid on mainnet.</p>
      {canExpand && <button className="button primary" disabled={!ready || error} onClick={playFullscreen}
        title="Play from the start with a three-second countdown, or resume immediately">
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
        {countdown > 0 && <div className={styles.lights} role="status">
          <span aria-hidden="true">{[3, 2, 1].map(n => <i key={n} data-lit={countdown <= n} />)}</span>
          <strong>Lights out in {countdown}</strong>
          <button type="button" onClick={() => void video.current?.play().catch(() => video.current?.focus())}>Skip countdown</button>
        </div>}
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
      <small>Browser totals since page load, including startup. Drop times are approximate. Updated on opening, pause and finish.</small>
    </details>
    {error && <p role="alert">Playback unavailable. <a href="/showcase/transcript.txt">Read the transcript</a> or download the MP4 below.</p>}
  </>;
}
