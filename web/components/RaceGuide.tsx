"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, Pause, Play } from "lucide-react";

const stages = [
  ["Starting grid", "Set the rules", "Post a bounty with criteria a worker and a verifier can both apply."],
  [
    "Lock in",
    "Seal the deal",
    "Fund the bounty in GNOT. Gno.land records the criteria hash and locks the payment in one transaction.",
  ],
  [
    "Full throttle",
    "Let work speak",
    "Submit the deliverable as text and commit its hash with your Gno.land wallet.",
  ],
  [
    "Pit stop",
    "Check the evidence",
    "The verifier evaluates each sealed clause. Uncertain rulings can go to an independent reviewer.",
  ],
  [
    "Race control",
    "Inspect the verdict",
    "Read the finding on every clause and check its digest against the signed on-chain record.",
  ],
  [
    "Finish line",
    "Settle the bounty",
    "An approval pays the worker less the 2% protocol fee. Rejection or expiry returns the full bounty to the poster.",
  ],
  ["Parc fermé", "Review the record", "Browse the public proof trail and check aggregate settlement activity."],
];

export function RaceGuide() {
  const [lap, setLap] = useState(0);
  const [drive, setDrive] = useState(false);
  const track = useRef<HTMLElement>(null);
  const road = useRef<SVGPathElement>(null);
  const car = useRef<SVGGElement>(null);
  const progress = useRef<SVGUseElement>(null);
  const bar = useRef<HTMLSpanElement>(null);

  function go(index: number) {
    const section = track.current?.querySelectorAll("article")[index];
    section?.scrollIntoView({
      block: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  useEffect(() => {
    const root = track.current;
    const path = road.current;
    const carElement = car.current;
    const progressElement = progress.current;
    const progressBar = bar.current;
    if (!root || !path || !carElement || !progressElement || !progressBar) return;
    let frame = 0,
      length = 0,
      scale = 1;
    let active = true;
    let centers: number[] = [];
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const draw = () => {
      frame = 0;
      if (!active || !root.isConnected) return;
      const rect = root.getBoundingClientRect();
      if (rect.top > innerHeight || rect.bottom < 0 || !length) return;
      const y = innerHeight * 0.5 - rect.top;
      const index = centers.reduce((best, v, i) => (Math.abs(v - y) < Math.abs(centers[best] - y) ? i : best), 0);
      setLap(index);
      const target = reduced.matches ? centers[index] : Math.min(centers[6], Math.max(centers[0], y));
      // The S bends are monotone in y. Map the viewport to actual arc length.
      let low = 0,
        high = length;
      for (let n = 0; n < 17; n++) {
        const mid = (low + high) / 2;
        if (path.getPointAtLength(mid).y < target) low = mid;
        else high = mid;
      }
      const point = path.getPointAtLength(low);
      const a = path.getPointAtLength(Math.max(0, low - 5));
      const b = path.getPointAtLength(Math.min(length, low + 5));
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 90;
      carElement.setAttribute("transform", `translate(${point.x} ${point.y}) rotate(${angle}) scale(${scale})`);
      progressElement.setAttribute("stroke-dasharray", `${low} ${length + 1}`);
      progressBar.style.width = `${(100 * low) / length}%`;
    };
    const schedule = () => {
      if (active && !frame) frame = requestAnimationFrame(draw);
    };
    const layout = () => {
      if (!active || !root.isConnected) return;
      const width = root.clientWidth;
      const narrow = width <= 760;
      scale = Math.min(1.95, Math.max(1.12, width / 680));
      root.style.setProperty("--lane", String(scale));
      centers = Array.from(root.querySelectorAll("article"), (el) => el.offsetTop + el.offsetHeight / 2);
      const side = (i: number) =>
        narrow ? width - (i % 2 ? 62 : 103) : width / 2 + (i % 2 ? -1 : 1) * Math.min(width * 0.253, 340);
      let d = `M ${side(0)} ${centers[0]}`;
      for (let i = 1; i < centers.length; i++) {
        const mid = (centers[i - 1] + centers[i]) / 2;
        d += ` C ${side(i - 1)} ${mid} ${side(i)} ${mid} ${side(i)} ${centers[i]}`;
      }
      path.setAttribute("d", d);
      length = path.getTotalLength();
      root
        .querySelectorAll(".stripe")
        .forEach((el, i) =>
          el.setAttribute("transform", `translate(${side(i * 6)} ${centers[i * 6]}) scale(${scale})`),
        );
      schedule();
    };
    const observer = new ResizeObserver(layout);
    observer.observe(root);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", layout);
    reduced.addEventListener("change", schedule);
    return () => {
      active = false;
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", layout);
      reduced.removeEventListener("change", schedule);
    };
  }, []);

  useEffect(() => {
    if (!drive) return;
    let frame = 0,
      last = performance.now(),
      position = scrollY;
    const stop = () => setDrive(false);
    const tick = (now: number) => {
      const lastStage = track.current?.querySelector("article:last-child");
      if (!lastStage?.isConnected) return;
      const end = lastStage.getBoundingClientRect();
      const remaining = end.top + end.height / 2 - innerHeight / 2;
      if (remaining <= 1) return stop();
      position += Math.min(remaining, (Math.min(50, now - last) * Math.max(135, innerHeight / 5)) / 1000);
      last = now;
      window.scrollTo({ top: position, behavior: "instant" });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    for (const event of ["wheel", "touchstart", "keydown"]) window.addEventListener(event, stop, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      for (const event of ["wheel", "touchstart", "keydown"]) window.removeEventListener(event, stop);
    };
  }, [drive]);

  return (
    <section id="format" aria-label="Race format" className="road-trip" ref={track}>
      <svg className="route-art" aria-hidden="true">
        <defs>
          <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M32 0H0V32" fill="none" stroke="#9caa96" strokeOpacity=".09" strokeWidth="1" />
          </pattern>
          <pattern id="check" width="14" height="14" patternUnits="userSpaceOnUse">
            <rect width="14" height="14" fill="#d4dacf" />
            <path d="M0 0H7V7H0ZM7 7H14V14H7Z" fill="#282f28" />
          </pattern>
          <linearGradient id="asphalt" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#343e36" />
            <stop offset="1" stopColor="#232c25" />
          </linearGradient>
          <linearGradient id="carpaint" x1="0" y1="0" x2="1" y2="0">
            <stop stopColor="#789b07" />
            <stop offset=".35" stopColor="#efff91" />
            <stop offset=".62" stopColor="#d5ff38" />
            <stop offset="1" stopColor="#779a04" />
          </linearGradient>
          <linearGradient id="carbon">
            <stop stopColor="#141915" />
            <stop offset=".5" stopColor="#596254" />
            <stop offset="1" stopColor="#141915" />
          </linearGradient>
          <filter id="shadow" x="-100%" y="-100%" width="300%" height="300%">
            <feDropShadow dx="4" dy="6" stdDeviation="4" floodColor="#000" floodOpacity=".8" />
          </filter>
        </defs>
        <defs>
          <linearGradient id="headlight" x2="0" y2="1">
            <stop stopColor="#f3ffc2" stopOpacity="0" />
            <stop offset="1" stopColor="#edff94" stopOpacity=".24" />
          </linearGradient>
          <radialGradient id="rear-light">
            <stop stopColor="#ff512e" stopOpacity=".95" />
            <stop offset="1" stopColor="#ff2700" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path ref={road} id="racing-line" fill="none" />
        <g fill="none" strokeLinecap="butt">
          {[
            [104, "#090c09"],
            [94, "#495448"],
            [85, "#ccd4bd"],
            [85, "#ba4c39", "13 14"],
            [74, "url(#asphalt)"],
            [64, "#ffffff38"],
            [62, "#2d3530"],
            [44, "#191e1a55"],
            [34, "#303934"],
            [1, "#cedfc6aa", "10 14"],
          ].map(([width, color, dash], i) => (
            <use
              key={i}
              href="#racing-line"
              stroke={String(color)}
              strokeWidth={`calc(${width}px * var(--lane))`}
              strokeDasharray={dash}
            />
          ))}
          <use ref={progress} href="#racing-line" stroke="var(--lime)" strokeWidth="3" opacity=".82" />
        </g>
        {[0, 6].map((i) => (
          <g key={i} className="stripe">
            <rect x="-37" y="-14" width="74" height="28" fill="url(#check)" />
            <text
              y={i ? 57 : -47}
              textAnchor="middle"
              fill="#d5ff38"
              fontFamily="monospace"
              fontSize="11"
              letterSpacing="3"
            >
              {i ? "FINISH" : "START"}
            </text>
          </g>
        ))}
        <g ref={car} className="race-car" filter="url(#shadow)">
          <path d="M-16 -25L-36 -95L36 -95L16 -25Z" fill="url(#headlight)" />
          <ellipse rx="11" ry="18" cy="41" fill="url(#rear-light)" />
          <g transform="scale(.94)">
            <path d="M-19-24H19V-16H-19Z" fill="#222a22" stroke="#73806c" strokeWidth=".8" />
            <rect x="-22" y="-27" width="44" height="7" rx="1" fill="url(#carpaint)" />
            <path d="M-22-27V-18M22-27V-18" stroke="#eaffb4" strokeWidth="2" />
            <g fill="#111512" stroke="#606b5b" strokeWidth=".7">
              <rect x="-22" y="-15" width="10" height="17" rx="3" />
              <rect x="12" y="-15" width="10" height="17" rx="3" />
              <rect x="-23" y="17" width="12" height="20" rx="3" />
              <rect x="11" y="17" width="12" height="20" rx="3" />
            </g>
            <g stroke="#858d7f" strokeWidth="1" opacity=".6">
              <path d="M-19-13V0M19-13V0M-20 19V34M20 19V34" />
            </g>
            <path d="M-14-11H14M-15 1H15M-16 23H16M-16 30H16" stroke="#7b8477" strokeWidth="2" />
            <path
              d="M-4-29H4L7-7L15 4L13 19L7 28L6 37H-6L-7 28L-13 19L-15 4L-7-7Z"
              fill="url(#carpaint)"
              stroke="#0c1208"
              strokeWidth="1"
            />
            <path d="M-10 4L-6 14L-6 26L-11 18ZM10 4L6 14L6 26L11 18Z" fill="#263b10" />
            <path d="M0-28V-7" stroke="#f4ffca" strokeWidth="1.4" />
            <ellipse cy="4" rx="5.6" ry="9" fill="#111610" />
            <path d="M-4 0L0-4L4 0M-5 7L0 12L5 7" fill="none" stroke="#e8fbc1" strokeWidth="1.2" />
            <circle cy="5" r="3" fill="#e8efcf" />
            <path d="M-3 15H3V28H-3Z" fill="#20291c" />
            <text x="0" y="-11" fill="#141d0a" fontSize="5" textAnchor="middle" fontWeight="900">
              R
            </text>
            <rect
              x="-16"
              y="33"
              width="32"
              height="7"
              rx="1"
              fill="url(#carbon)"
              stroke="#acdc31"
              strokeWidth="1"
            />
            <path d="M-16 33H16" stroke="#d5ff38" strokeWidth="2" />
            <rect x="-2" y="39" width="4" height="2" fill="#ff624d" />
          </g>
        </g>
      </svg>
      <h2 className="sr-title">Drive through seven stages of a Rubric bounty</h2>
      <div className="lap-hud">
        <div className="lap-count">
          <strong>0{lap + 1}</strong>/07 <span>{stages[lap][0]}</span>
        </div>
        <div className="lap-controls">
          {stages.map(([name], i) => (
            <button
              key={name}
              aria-label={name}
              title={name}
              aria-current={lap === i ? "step" : undefined}
              onClick={() => {
                setDrive(false);
                go(i);
              }}
            >
              0{i + 1}
            </button>
          ))}
        </div>
        <button
          className="autopilot"
          onClick={() => {
            if (!drive && lap === 6) track.current?.scrollIntoView({ behavior: "instant" });
            setDrive(!drive);
          }}
        >
          {drive ? (
            <>
              <Pause size={14} />
              Pause drive
            </>
          ) : (
            <>
              <Play size={14} />
              Auto drive
            </>
          )}
        </button>
        <div className="track-line">
          <span ref={bar} />
        </div>
      </div>
      {stages.map(([phase, title, body], i) => (
        <article key={phase} data-active={i === lap}>
          <div className="wrap">
            <div className="stage-story">
              <div className="eyebrow">
                <span className="signal" /> Sector 0{i + 1} / {phase}
              </div>
              <h3>
                {title.slice(0, title.lastIndexOf(" "))} <em>{title.split(" ").at(-1)}.</em>
              </h3>
              <p>{body}</p>
              {i === 6 ? (
                <Link className="button primary" href="/demo">
                  Try a bounty <ArrowDown size={16} />
                </Link>
              ) : (
                <button
                  className="button outline"
                  onClick={() => {
                    setDrive(false);
                    go(i + 1);
                  }}
                >
                  {i === 0 ? "Start the circuit" : "Next sector"} <ArrowDown size={15} />
                </button>
              )}
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}
