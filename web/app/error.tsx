"use client";
import Link from "next/link";

export default function ErrorBoundary({ reset }: { reset: () => void }) {
  return (
    <div className="wrap dashboard">
      <div className="eyebrow">RUBRIC / SERVICE ERROR</div>
      <h1>Unable to load this view</h1>
      <p className="message">Retry the request, or open the practice circuit while the service recovers.</p>
      <div className="actions">
        <button className="button primary" onClick={reset}>
          Retry
        </button>
        <Link href="/demo" className="button outline">
          Guided demo
        </Link>
      </div>
    </div>
  );
}
