"use client";

import { useEffect, useState } from "react";
import { receiptURL, type ProofBundle } from "@/lib/proof";
import { replayEvents } from "@/lib/race-replay";

export function RaceReplay({ bundle, live, verified }: { bundle: ProofBundle; live: boolean; verified: boolean }) {
  const events = replayEvents(bundle);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMotionAllowed(!media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const last = events.length - 1;
  useEffect(() => {
    if (!playing || index >= last || !motionAllowed) return;
    const timer = window.setTimeout(() => setIndex(position => position + 1), 1800);
    return () => window.clearTimeout(timer);
  }, [playing, motionAllowed, index, last]);
  if (!events.length) return null;
  const event = events[Math.min(index, last)];
  const play = playing && index < last;
  function select(position: number) {
    setPlaying(false);
    setIndex(position);
  }
  return (
    <section aria-label="Race Replay" className="proof-check">
      <h3>Race Replay</h3>
      <p>{verified ? "Fresh chain verification completed." : live ? "Events from the receipt index." :
        "Imported archive. Verify the chain reference to confirm provenance."} Signed review notes are off-chain.</p>
      <div className="actions proof-controls">
        <button type="button" className="button outline" disabled={index <= 0} onClick={() => select(index - 1)}>Previous event</button>
        <button type="button" className="button outline" disabled={index >= last} onClick={() => select(index + 1)}>Next event</button>
        {motionAllowed && last > 0 && <button type="button" className="button outline" onClick={() => {
          if (play) setPlaying(false);
          else {
            if (index >= last) setIndex(0);
            setPlaying(true);
          }
        }}>{play ? "Pause replay" : "Play replay"}</button>}
        <label>Timeline event{" "}
          <select value={Math.min(index, last)} onChange={e => select(Number(e.target.value))}>
            {events.map((item, position) => <option key={item.id} value={position}>{position + 1}. {item.title}</option>)}
          </select>
        </label>
      </div>
      <div aria-live={play ? "off" : "polite"}>
        <p><strong>{event.title}</strong> · {event.source === "chain" ? "Chain receipt" : "Signed off-chain"}</p>
        <p><time dateTime={new Date(event.time).toISOString()}>{new Date(event.time).toUTCString()}</time></p>
        {event.signer && <code>{event.signer}</code>}
        {event.receipt && <>
          <p>Block {event.receipt.height}{live && <> · <a href={receiptURL(bundle.network, event.receipt)}>Inspect transaction</a></>}</p>
          <code>{event.receipt.hash}</code>
          {event.receipt.commitment && <p>Commitment <code>{event.receipt.commitment}</code></p>}
        </>}
      </div>
    </section>
  );
}
