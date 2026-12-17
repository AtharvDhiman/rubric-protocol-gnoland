"use client";

import { navigationPrefix, scopedHref } from "@/lib/public-demo";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronRight, Menu, X } from "lucide-react";
import { CircuitSearch } from "./CircuitSearch";
import styles from "./SiteHeader.module.css";

const realmLinks = [
  { href: "/workflows", label: "Workflows" },
  { href: "/proof", label: "Proof Explorer" },
  { href: "/workbench", label: "Workbench" },
  { href: "/activity", label: "Activity" },
  { href: "/podium", label: "Podium" },
  { href: "/telemetry", label: "Telemetry" },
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
const mainnetLinks = [
  { href: "/mainnet", label: "Mainnet" },
  { href: "/mainnet/circuit", label: "Bounties" },
  { href: "/mainnet/workflows", label: "Workflows" },
  { href: "/mainnet/proof", label: "Proof Explorer" },
  { href: "/mainnet#settings", label: "Contract" },
  { href: "/v25/circuit", label: "Onyx V25" },
];

export function SiteHeader({ defaultV24 }: { defaultV24: boolean }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  // Keep speculative route downloads out of the film's startup buffer.
  const prefetch = path === "/showcase" ? false : null;
  const prefix = navigationPrefix(path, defaultV24);
  const scoped = prefix && path.startsWith(prefix + "/");
  const links = prefix === "/mainnet" ? mainnetLinks : [
    ...(scoped ? [] : [...entryLinks, { href: "/mainnet", label: "Mainnet" }]),
    ...(scoped ? realmLinks : tools).map(link => ({ ...link, href: scopedHref(prefix, link.href) })),
  ];
  const toggle = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);

  useEffect(() => {
    if (open) navigation.current?.querySelector("a")?.focus();
  }, [open]);

  return (
    <header
      className={`topbar ${styles.header}`}
      data-film={path === "/showcase" || undefined}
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
          prefetch={prefetch}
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
            const section = href.split("?")[0];
            const selected = section === path || (section === prefix + "/proof" && path.startsWith(section + "/"));
            return (
              <Link
                key={href}
                prefetch={prefetch}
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
            prefetch={prefetch}
            className={`button outline launch ${styles.launch}`}
            aria-current={path === prefix + "/circuit" ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            {prefix === "/mainnet" ? "Open mainnet" : prefix ? "Onyx " + prefix.slice(1).toUpperCase() : "Launch app"} <ArrowUpRight size={17} aria-hidden />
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
