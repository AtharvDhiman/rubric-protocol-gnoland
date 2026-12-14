"use client";

import { useEffect, useState } from "react";
import { connectWallet, currentAccount, signNote } from "./adena";
import type { CircuitNetwork } from "./circuit";

export async function requestJson<T>(url: string, options?: { payload?: unknown; signal?: AbortSignal }) {
  const post = options?.payload !== undefined;
  const timeout = AbortSignal.timeout(post ? 45_000 : 16_000);
  const response = await fetch(url, {
    cache: "no-store",
    signal: options?.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
    ...(post ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.payload) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error ?? "The request failed. Please try again.");
  if (result === null) throw new Error("The server returned an unreadable response. Please try again.");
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

  useEffect(() => {
    if (!network || !wallet || busy) return;
    let active = true;
    const checkSession = async () => {
      try {
        const session = await requestJson<{ wallet: string | null }>("/api/v2/session");
        if (!active) return;
        if (session.wallet !== wallet) {
          setWallet(null);
          setProblem("The wallet session changed. Sign in again.");
          return;
        }
        if (window.adena && await currentAccount(network.chainId) !== wallet && active) {
          setWallet(null);
          setProblem("The active account changed. Sign in with the new account.");
        }
      } catch (error) {
        if (active) setProblem(error instanceof Error ? error.message : "Reconnect the wallet to continue.");
      }
    };
    window.addEventListener("focus", checkSession);
    return () => {
      active = false;
      window.removeEventListener("focus", checkSession);
    };
  }, [busy, network, wallet]);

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
