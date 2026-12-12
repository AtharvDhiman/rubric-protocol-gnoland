"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

export function HeroRace() {
  const video = useRef<HTMLVideoElement>(null);
  const requested = useRef<boolean | null>(null);
  const syncPlayback = useRef<() => void>(() => {});
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const media = video.current;
    if (!media) return;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;

    function sync() {
      if (!media || media.error) return;
      if (!visible || document.hidden || !(requested.current ?? !reducedMotion.matches)) {
        media.pause();
        return;
      }
      if (!media.hasAttribute("src")) media.src = "/night-circuit-v2.mp4";
      void media.play().catch(() => {});
    }

    syncPlayback.current = sync;
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        sync();
      },
      { threshold: 0.1 },
    );
    observer.observe(media);
    reducedMotion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      syncPlayback.current = () => {};
      observer.disconnect();
      reducedMotion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      media.pause();
    };
  }, []);

  return (
    <>
      <video
        ref={video}
        className="hero-race"
        poster="/night-circuit-poster-v2.webp"
        muted
        loop
        playsInline
        preload="none"
        aria-hidden="true"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => {
          setFailed(true);
          setPlaying(false);
        }}
      />
      {!failed && (
        <button
          className="button outline hero-motion"
          type="button"
          onClick={() => {
            requested.current = !playing;
            syncPlayback.current();
          }}
        >
          {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
          {playing ? "Pause motion" : "Play motion"}
        </button>
      )}
    </>
  );
}
