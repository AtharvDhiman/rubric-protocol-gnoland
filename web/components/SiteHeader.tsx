"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";

const links = [
  { href: "/#format", label: "Drive the circuit" },
  { href: "/demo", label: "Try demo" },
  { href: "/proof", label: "Proof Explorer" },
  { href: "/workbench", label: "Workbench" },
  { href: "/activity", label: "Activity" },
  { href: "/circuit?view=stats", label: "Telemetry" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const toggle = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open) navigation.current?.querySelector("a")?.focus();
  }, [open]);

  return (
    <header
      className="topbar"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <div className="wrap top-inner">
        <Link href="/" className="wordmark" aria-label="Rubric home" onClick={() => setOpen(false)}>
          <Image src="/proof-circuit-logo.png" alt="" width={38} height={38} />
          RUBRIC<span>PROOF CIRCUIT</span>
        </Link>
        <nav ref={navigation} id="site-navigation" aria-label="Primary navigation" data-open={open}>
          {links.map(({ href, label }) => {
            const selected = href === path || (href === "/proof" && path.startsWith("/proof/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={selected ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="header-actions">
          <Link href="/circuit" className="button outline launch" onClick={() => setOpen(false)}>
            Launch app <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
          <button
            ref={toggle}
            className="button outline menu-toggle"
            type="button"
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="site-navigation"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}
