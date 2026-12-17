"use client";

import { useRef, useState } from "react";
import styles from "./showcase.module.css";

const chapters = [
  [0, "The brief"], [22, "How escrow works"], [34, "Adena on Onyx"],
  [75, "AI verification"], [94, "Review and voting"], [112, "Mainnet payout"],
  [161, "Proof Explorer"], [182, "Roadmap"],
] as const;

export function Film() {
  const video = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(0);
  const [error, setError] = useState(false);
  return <>
    <div className={styles.player}>
      <video ref={video} controls playsInline preload="metadata" poster="/showcase/cover.webp"
        aria-label="Rubric Protocol project walkthrough" src="/showcase/proof-circuit.mp4"
        onTimeUpdate={e => {
          const time = e.currentTarget.currentTime;
          setActive(chapters.findLastIndex(([at]) => time >= at));
        }} onError={() => setError(true)}>
        <track kind="captions" label="English" srcLang="en" src="/showcase/en.vtt" />
        <track kind="subtitles" label="हिन्दी" srcLang="hi" src="/showcase/hi.vtt" />
      </video>
      <div className={styles.chapters} role="group" aria-label="Film chapters">
        <h2>Chapters <small>03:24</small></h2>
        {chapters.map(([at, title], i) =>
          <button type="button" key={at} aria-current={active === i ? "true" : undefined} onClick={() => {
            const player = video.current;
            if (!player) return;
            player.currentTime = at;
            void player.play().catch(() => player.focus());
          }}>
            <small>{Math.floor(at / 60)}:{String(at % 60).padStart(2, "0")}</small>{title}
          </button>)}
      </div>
    </div>
    {error && <p role="alert">Playback unavailable. <a href="/showcase/transcript.txt">Read the transcript</a> or download the MP4 below.</p>}
  </>;
}
