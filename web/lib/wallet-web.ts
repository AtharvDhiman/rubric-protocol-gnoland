"use client";

import { useEffect, useState } from "react";
import { connectWallet, signNote } from "./adena";
import type { CircuitNetwork } from "./circuit";

export async function requestJson<T>(url: string, options?: { payload?: unknown; signal?: AbortSignal }) {
  const post = options?.payload !== undefined;
  const response = await fetch(url, {
    cache: "no-store",
    signal: options?.signal ?? AbortSignal.timeout(10000),
    ...(post ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.payload) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "The request failed.");
  return result as T;
}

export function useWalletWebSession() {
  const [wallet, setWallet] = useState<string | null>(null);
  const [network, setNetwork] = useState<CircuitNetwork | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let mounted = true;
    requestJson<{ wallet: string | null; network: CircuitNetwork }>("/api/v2/session").then(value => {
      if (!mounted) return;
      setWallet(value.wallet);
      setNetwork(value.network);
    }).catch(error => {
      if (mounted) setProblem(error.message);
    }).finally(() => {
      if (mounted) setBusy(false);
    });
    return () => { mounted = false; };
  }, []);

  async function toggle() {
    if (!network || busy) return;
    setProblem("");
    setBusy(true);
    try {
      if (wallet) {
        await requestJson("/api/v2/session", { payload: { action: "sign-out" } });
        setWallet(null);
      } else {
        const account = await connectWallet(network);
        const { data, nonce, expires, purpose } = await requestJson<{
          data: string; nonce: string; expires: number; purpose: string;
        }>("/api/v2/session", { payload: { action: "challenge", wallet: account } });
        const proof = await signNote(network, account, data, purpose);
        await requestJson("/api/v2/session", { payload: { action: "sign-in", wallet: account, nonce, expires, proof } });
        setWallet(account);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Wallet request failed.");
    } finally {
      setBusy(false);
    }
  }
  return { wallet, network, busy, problem, toggle };
}
