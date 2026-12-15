import { useEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./Circuit.module.css";

export function CircuitTools({ view, children, action }: { view: string; children: ReactNode; action: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const nav = el.parentElement!;
    const [previous, next] = nav.querySelectorAll("button");
    const update = () => {
      previous.disabled = el.scrollLeft < 1;
      next.disabled = el.scrollWidth - el.clientWidth - el.scrollLeft < 1;
    };
    const layout = () => {
      // Measure the links against the full row before reserving room for arrows.
      nav.removeAttribute("data-scroll");
      nav.toggleAttribute("data-scroll", el.scrollWidth > el.clientWidth + 1);
      const current = el.querySelector<HTMLElement>("[aria-current]");
      if (current) {
        const x = current.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
        el.scrollLeft = Math.max(0, x);
      }
      update();
    };
    const observer = new ResizeObserver(layout);
    const observeLinks = () => {
      observer.disconnect();
      observer.observe(nav);
      for (const link of el.children) observer.observe(link);
    };
    const links = new MutationObserver(observeLinks);
    links.observe(el, { childList: true });
    observeLinks();
    el.addEventListener("scroll", update);
    layout();
    return () => {
      observer.disconnect();
      links.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [view]);

  function scroll(direction: number) {
    const el = row.current!;
    el.scrollBy({ left: direction * el.clientWidth * 0.8,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  return (
    <nav className={`dashboard-nav ${styles.tools}`} aria-label="Circuit tools">
      <button type="button" aria-label="Scroll tools left" onClick={() => scroll(-1)}><ChevronLeft size={18} /></button>
      {/* Keep the action in reach while browsing. On its own page it scrolls like the other active links. */}
      <div ref={row}>{children}{view === "create" && action}</div>
      <button type="button" aria-label="Scroll tools right" onClick={() => scroll(1)}><ChevronRight size={18} /></button>
      {view !== "create" && action}
    </nav>
  );
}
