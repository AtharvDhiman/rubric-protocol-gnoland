"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

export function GarageShot() {
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scene.current;
    if (!element) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;

    function update() {
      frame = 0;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const progress = reduced.matches
        ? 0.5
        : Math.min(1, Math.max(0, (window.innerHeight - rect.top) / (window.innerHeight + rect.height)));
      element.style.setProperty("--garage-progress", String(progress));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        schedule();
        window.addEventListener("scroll", schedule, { passive: true });
      } else {
        window.removeEventListener("scroll", schedule);
      }
    });
    observer.observe(element);
    reduced.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      reduced.removeEventListener("change", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <div ref={scene} className="proof-feature-art" aria-hidden="true">
      <Image src="/pit-garage.webp" alt="" fill unoptimized />
    </div>
  );
}
