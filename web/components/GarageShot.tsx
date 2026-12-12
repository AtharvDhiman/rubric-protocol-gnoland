"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

const labels = {
  idle: "Roll car forward",
  playing: "Pause rollout",
  paused: "Resume rollout",
  finished: "Replay rollout",
};

export function GarageShot() {
  const video = useRef<HTMLVideoElement>(null);
  const intent = useRef<"automatic" | "play" | "pause">("automatic");
  const syncPlayback = useRef<() => void>(() => {});
  const [phase, setPhase] = useState<keyof typeof labels>("idle");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const media = video.current;
    if (!media) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let coverage = 0;

    function sync() {
      if (!media || media.error) return;
      const auto = intent.current === "automatic" && coverage >= 0.4 && !reduced.matches && !media.ended;
      if (!coverage || document.hidden || !(intent.current === "play" || auto)) {
        media.pause();
        return;
      }
      if (!media.hasAttribute("src")) media.src = "/garage-rollout.mp4";
      void media.play().catch(() => {});
    }

    syncPlayback.current = sync;
    const observer = new IntersectionObserver(
      ([entry]) => {
        coverage = entry.intersectionRatio;
        sync();
      },
      { threshold: [0, 0.4] },
    );
    observer.observe(media);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      syncPlayback.current = () => {};
      observer.disconnect();
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      media.pause();
    };
  }, []);

  return (
    <div className="proof-feature-art">
      <video
        ref={video}
        className="garage-rollout"
        poster="/garage-rollout-poster.webp"
        muted
        playsInline
        preload="none"
        aria-hidden="true"
        onPlaying={() => setPhase("playing")}
        onPause={(event) => setPhase(event.currentTarget.ended ? "finished" : "paused")}
        onEnded={() => {
          intent.current = "pause";
          setPhase("finished");
        }}
        onError={() => setFailed(true)}
      />
      {!failed && (
        <button
          className="button outline garage-motion"
          type="button"
          onClick={() => {
            intent.current = phase === "playing" ? "pause" : "play";
            if (video.current?.ended) video.current.currentTime = 0;
            syncPlayback.current();
          }}
        >
          {phase === "playing" ? (
            <Pause size={15} aria-hidden="true" />
          ) : phase === "finished" ? (
            <RotateCcw size={15} aria-hidden="true" />
          ) : (
            <Play size={15} aria-hidden="true" />
          )}
          {labels[phase]}
        </button>
      )}
    </div>
  );
}
