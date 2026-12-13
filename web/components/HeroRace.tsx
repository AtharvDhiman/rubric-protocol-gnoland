"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { drawRace, loadImage, makeCarLayer, raceSize } from "@/lib/hero-race";

export function HeroRace() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const running = useRef(false);
  const syncPlayback = useRef<() => void>(() => {});
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState(false);
  const [requested, setRequested] = useState<boolean | null>(null);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    function applyMotionPreference() {
      const play = requested ?? !preference.matches;
      running.current = play;
      setPlaying(play);
      syncPlayback.current();
    }
    applyMotionPreference();
    preference.addEventListener("change", applyMotionPreference);
    return () => preference.removeEventListener("change", applyMotionPreference);
  }, [requested]);

  const loadMotion = playing || ready;
  useEffect(() => {
    if (!loadMotion || !canvas.current) return;
    const target = canvas.current;
    const context = target.getContext("2d", { alpha: false });
    if (!context) {
      requestAnimationFrame(() => setFailure(true));
      return;
    }

    let active = true;
    let visible = false;
    let frame = 0;
    let previous = 0;
    let elapsed = 0;
    let render: (() => void) | undefined;
    const scale = target.width / raceSize.width;
    context.setTransform(scale, 0, 0, scale, 0, 0);

    function tick(now: number) {
      if (!active || !render || !running.current || !visible || document.hidden) return;
      elapsed += previous ? Math.min((now - previous) / 1000, 0.05) : 0;
      render();
      previous = now;
      frame = requestAnimationFrame(tick);
    }

    function syncVisibility() {
      cancelAnimationFrame(frame);
      previous = 0;
      if (active && render && running.current && visible && !document.hidden) frame = requestAnimationFrame(tick);
    }

    syncPlayback.current = syncVisibility;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncVisibility();
    });
    observer.observe(target);
    document.addEventListener("visibilitychange", syncVisibility);

    Promise.all([loadImage("/race-track.webp"), loadImage("/proof-circuit.webp")])
      .then(([track, poster]) => {
        if (!active) return;
        const car = makeCarLayer(poster);
        render = () => drawRace(context, track, car, elapsed);
        render();
        setReady(true);
        syncVisibility();
      })
      .catch(() => {
        if (active) setFailure(true);
      });

    return () => {
      active = false;
      syncPlayback.current = () => {};
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, [loadMotion]);

  return (
    <>
      <canvas
        ref={canvas}
        className="hero-race"
        width={1280}
        height={720}
        aria-hidden="true"
        data-ready={ready}
        data-playing={ready && playing}
      />
      {!failure && (
        <button
          className="button outline hero-motion"
          type="button"
          onClick={() => {
            running.current = !playing;
            syncPlayback.current();
            setRequested(!playing);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          {playing ? "Pause motion" : "Play motion"}
        </button>
      )}
    </>
  );
}
