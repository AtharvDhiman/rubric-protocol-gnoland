import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import Link from "next/link";
import styles from "./ProofReceipt.module.css";

export function ProofValue({ label, value, passport, copyLabel }: {
  label: string;
  value: string;
  passport?: string;
  copyLabel?: string;
}) {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("Copied");
    } catch {
      setNotice("Select the value to copy it manually.");
    }
  }

  return (
    <div className={styles.value}>
      <span className={styles.caption}>{label}</span>
      <button className={"proof-controls " + styles.copy} type="button" onClick={() => void copy()}
        aria-label={copyLabel ?? "Copy " + label} title={copyLabel ?? "Copy " + label}>
        {notice === "Copied" ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
      </button>
      {passport ? <Link href={passport} title={"Open " + label + " passport"}><code>{value}</code></Link> : <code>{value}</code>}
      <span role="status" className={styles.copyStatus}>{notice}</span>
    </div>
  );
}
