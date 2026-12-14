"use client";

import Image from "next/image";
import { useState } from "react";

export function ShareQr({ path, label }: { path: string; label: string }) {
  const [url, setUrl] = useState("");
  const [failure, setFailure] = useState(false);
  const [busy, setBusy] = useState(false);
  async function reveal() {
    setBusy(true);
    setFailure(false);
    try {
      const { default: encode } = await import("qr");
      const link = new URL(path, window.location.origin);
      if (link.origin !== window.location.origin) throw new Error("Unexpected QR destination.");
      setUrl("data:image/svg+xml," + encodeURIComponent(encode(link.href, "svg", { border: 4 })));
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  }
  return <div className="proof-controls">
    {url ? <Image src={url} width={152} height={152} alt={label} unoptimized /> :
      <button type="button" className="button outline" disabled={busy} onClick={() => void reveal()}>
        {busy ? "Preparing QR…" : "Show share QR"}
      </button>}
    {failure && <p role="status">QR unavailable. Copy the public link.</p>}
  </div>;
}
