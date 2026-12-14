import type { useWalletWebSession } from "@/lib/wallet-web";

export function WalletWebButton({ session }: { session: ReturnType<typeof useWalletWebSession> }) {
  return <div className="form">
    <button className="button outline" type="button" onClick={session.toggle} disabled={session.busy || !session.network}>
      {session.busy ? "Waiting for wallet…" : session.wallet ? "Sign out" : "Sign in with Adena"}
    </button>
    {session.network && <small>{session.network.chainId}{session.network.chainId === "gnoland-1" && " · read only"}</small>}
    {session.wallet && <small title={session.wallet}>{session.wallet.slice(0, 9)}…{session.wallet.slice(-5)}</small>}
    {session.problem && <p role="alert">{session.problem}</p>}
  </div>;
}
