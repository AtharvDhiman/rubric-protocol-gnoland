"use client";

import { navigationPrefix } from "@/lib/public-demo";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronRight, Menu, X } from "lucide-react";
import { CircuitSearch } from "./CircuitSearch";
import styles from "./SiteHeader.module.css";

const v24Links = [
  { href: "/v24/workflows", label: "Workflows" },
  { href: "/v24/proof", label: "Proof Explorer" },
  { href: "/v24/workbench", label: "Workbench" },
  { href: "/v24/activity", label: "Activity" },
  { href: "/v24/podium", label: "Podium" },
  { href: "/v24/telemetry", label: "Telemetry" },
];
const entryLinks = [
  { href: "/#format", label: "Drive the circuit" },
  { href: "/demo", label: "Try demo" },
];
const tools = [
  { href: "/proof", label: "Proof Explorer" },
  { href: "/workbench", label: "Workbench" },
  { href: "/activity", label: "Activity" },
  { href: "/telemetry", label: "Telemetry" },
];

export function SiteHeader({ defaultV24 }: { defaultV24: boolean }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const prefix = navigationPrefix(path, defaultV24);
  const v24 = prefix === "/v24";
  const links = v24 && path.startsWith("/v24") ? v24Links : [
    ...entryLinks,
    ...tools.map(link => ({ ...link, href: prefix + link.href })),
  ];
  const toggle = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open) navigation.current?.querySelector("a")?.focus();
  }, [open]);

  return (
    <header
      className={`topbar ${styles.header}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open || event.currentTarget.querySelector("dialog[open]")) return;
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <div className={`wrap top-inner ${styles.row}`}>
        <Link
          href="/"
          className={`wordmark ${styles.brand}`}
          aria-label="Rubric home"
          aria-current={path === "/" ? "page" : undefined}
          onClick={() => setOpen(false)}
        >
          <Image src="/proof-circuit-logo.png" alt="" width={38} height={38} />
          RUBRIC<span>PROOF CIRCUIT</span>
        </Link>
        <nav ref={navigation} className={styles.nav} id="site-navigation" aria-label="Primary navigation" data-open={open}>
          {links.map(({ href, label }) => {
            const selected = href === path || (href === prefix + "/proof" && path.startsWith(href + "/"));
            return (
              <Link
                key={href}
                href={href}
                aria-current={selected ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                {label} <ChevronRight size={17} aria-hidden />
              </Link>
            );
          })}
        </nav>
        <div className={`header-actions ${styles.actions}`}>
          <CircuitSearch key={path} prefix={prefix} onVisit={() => setOpen(false)} />
          <Link
            href={prefix + "/circuit"}
            className={`button outline launch ${styles.launch}`}
            aria-current={path === prefix + "/circuit" ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            {v24 ? "Onyx V24" : "Launch app"} <ArrowUpRight size={17} aria-hidden />
          </Link>
          <button
            ref={toggle}
            className={`button outline menu-toggle ${styles.toggle}`}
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
