"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";

const muteKey = "rubric.engine.muted";
const volume = 0.42;

// One player per circuit. The countdown can warm the local file without
// opening an audio device. Only Launch, Auto drive or unmute can start it.
class EnginePlayer {
  private context?: AudioContext;
  private recording?: Promise<ArrayBuffer>;
  private decoded?: Promise<AudioBuffer>;
  private active?: { source: AudioBufferSourceNode; gain: GainNode };
  private request = 0;

  prepare() {
    return this.recording ??= fetch("/audio/formula-engine.mp3").then(response => {
      if (!response.ok) throw new Error("Engine recording unavailable");
      return response.arrayBuffer();
    }).catch(error => {
      this.recording = undefined;
      throw error;
    });
  }

  async play(onFailure: () => void) {
    if (document.hidden || this.active) return;
    const request = ++this.request;
    try {
      // Resume inside the user's gesture, before waiting for the network.
      const ctx = this.context ??= new AudioContext();
      const resumed = ctx.resume();
      const clip = this.decoded ??= this.prepare().then(bytes => ctx.decodeAudioData(bytes));
      const [buffer] = await Promise.all([clip, resumed]);
      if (request !== this.request || document.hidden) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.035);
      source.connect(gain).connect(ctx.destination);
      source.start();
      this.active = { source, gain };
    } catch {
      // A blocked audio device or missing file must never block a drive.
      if (request !== this.request) return;
      this.dispose();
      onFailure();
    }
  }

  stop() {
    const request = ++this.request;
    const ctx = this.context;
    const suspend = () => {
      if (this.request === request && ctx?.state === "running") void ctx.suspend().catch(() => {});
    };
    if (!this.active) return suspend();
    const { source, gain } = this.active;
    this.active = undefined;
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      suspend();
    };
    const now = source.context.currentTime;
    gain.gain.setTargetAtTime(0, now, 0.021);
    source.stop(now + 0.14);
  }

  dispose() {
    this.stop();
    void this.context?.close().catch(() => {});
    this.context = undefined;
    this.recording = undefined;
    this.decoded = undefined;
  }
}

export function useEngineSound(driving: boolean) {
  const [player] = useState(() => new EnginePlayer());
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try { setEnabled(localStorage.getItem(muteKey) !== "1"); } catch { /* Storage is optional. */ }
    });
    return () => {
      cancelAnimationFrame(frame);
      player.dispose();
    };
  }, [player]);

  useEffect(() => {
    if (!driving) player.stop();
  }, [driving, player]);

  function start() {
    void player.play(() => setEnabled(false));
  }

  return {
    enabled,
    prepare() {
      if (enabled) void player.prepare().catch(() => {});
    },
    play() {
      if (enabled) start();
    },
    toggle() {
      setEnabled(!enabled);
      try { localStorage.setItem(muteKey, enabled ? "1" : "0"); } catch { /* Keep in memory. */ }
      if (enabled) player.stop();
      else if (driving) start();
    },
  };
}

export type Engine = ReturnType<typeof useEngineSound>;

export function EngineToggle({ engine }: { engine: Engine }) {
  const Icon = engine.enabled ? Volume2 : VolumeX;
  return (
    <button type="button" className="engine-toggle" aria-label="Engine sound"
      aria-pressed={engine.enabled} title={engine.enabled ? "Mute engine" : "Unmute engine"}
      onClick={engine.toggle}>
      <Icon size={18} aria-hidden />
    </button>
  );
}
