import type { CircuitNetwork } from "./circuit";
import { addressPattern, transactionHash, maxDeposit, notePurpose } from "./circuit";

type Result = { status?: string; code?: number | string; type?: string; message?: string; data?: Record<string, unknown> };
type Adena = {
  AddEstablish(name: string): Promise<Result>;
  GetAccount(): Promise<Result>;
  SignArbitrary?(input: { signer: string; data: string; purpose: string }): Promise<Result>;
  DoContract(input: { messages: object[]; networkInfo: { chainId: string; rpcUrl: string } }): Promise<Result>;
};

declare global {
  interface Window {
    adena?: Adena;
  }
}

function extension() {
  if (!window.adena) throw new Error("Install the Adena extension and add the circuit network before connecting.");
  return window.adena;
}

function assertSuccess(result: Result) {
  if (result.status !== "success" && result.status !== "SUCCESS") {
    throw new Error(typeof result.message === "string" ? result.message : "Adena declined the request.");
  }
  return result.data ?? {};
}

export async function currentAccount(chainId: string) {
  const info = assertSuccess(await extension().GetAccount());
  if (info.chainId !== chainId) throw new Error(`Switch Adena to chain ${chainId} and try again.`);
  const address = info.address;
  if (typeof address !== "string" || !addressPattern.test(address))
    throw new Error("Adena returned an invalid Gno.land address.");
  return address;
}

export async function connectWallet(net: CircuitNetwork) {
  const result = await extension().AddEstablish("Rubric · Proof Circuit");
  if (result.type !== "ALREADY_CONNECTED") assertSuccess(result);
  return currentAccount(net.chainId);
}

export async function callRealm(net: CircuitNetwork, caller: string, func: string, args: string[], amount = 0) {
  if (net.chainId === "gnoland-1") throw new Error("Mainnet is in read-only mode.");
  if ((await currentAccount(net.chainId)) !== caller)
    throw new Error("The active account changed. Reconnect Adena before signing.");
  if (!net.realm) throw new Error("The escrow realm is unavailable.");
  const messages = [
    {
      type: "/vm.m_call",
      value: {
        caller,
        func,
        pkg_path: net.realm,
        args,
        send: amount ? `${amount}ugnot` : "",
        max_deposit: `${maxDeposit}ugnot`,
      },
    },
  ];
  const data = assertSuccess(
    await extension().DoContract({ messages, networkInfo: { chainId: net.chainId, rpcUrl: net.rpc } }),
  );
  return transactionHash(data.hash);
}

export async function signNote(net: CircuitNetwork, signer: string, data: string, purpose: string = notePurpose) {
  if ((await currentAccount(net.chainId)) !== signer) throw new Error("Reconnect the correct wallet account.");
  const wallet = extension();
  if (!wallet.SignArbitrary) throw new Error("Update Adena to sign this message.");
  return assertSuccess(await wallet.SignArbitrary({ signer, data, purpose }));
}
