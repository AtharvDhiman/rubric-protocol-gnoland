import { bech32 } from "@scure/base";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onyxV24Realm } from "./onyx-v24";
import { checkFunds, callRealm, connectWallet, currentAccount, signNote, UnknownTransactionError } from "./adena";
import { maxDeposit } from "./circuit";

const wallet = bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(2)));
const other = bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(3)));
const network = { chainId: "dev", rpc: "http://localhost:26657", realm: "gno.land/r/demo/proofcircuit/v24", explorer: "" };
const id = "a".repeat(32);
const digest = "b".repeat(64);
const args = [id, digest];
const success = (data: object) => ({ status: "SUCCESS", data });
const account = (address: string = wallet, chainId = network.chainId) => success({ address, chainId });
const funds = { ...network, fee: 20_000, balance: maxDeposit + 20_100 };
const hash = btoa("x".repeat(32));

function setup() {
  const adena = {
    AddEstablish: vi.fn().mockResolvedValue(success({})),
    GetAccount: vi.fn().mockResolvedValue(account()),
    DoContract: vi.fn().mockResolvedValue(success({ hash, checkTx: { code: 0 }, deliverTx: { code: "0" } })),
    SignArbitrary: vi.fn().mockResolvedValue(success({ signature: "proof" })),
  };
  const request = vi.fn().mockImplementation(async () => Response.json(funds));
  vi.stubGlobal("window", { adena });
  vi.stubGlobal("fetch", request);
  return { adena, request };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Adena account and signatures", () => {
  it("binds V24 funding to the exact Onyx package and rejects a legacy response", async () => {
    const { request } = setup();
    const v24 = { chainId: "onyx-1", rpc: "https://rpc.onyx.testnets.gno.land", realm: onyxV24Realm, explorer: "" };
    const legacy = { ...v24, realm: v24.realm.slice(0, -4) };
    request.mockResolvedValueOnce(Response.json({ ...funds, ...legacy }));
    await expect(checkFunds(v24, wallet, 1)).rejects.toThrow("realm changed");
    expect(request).toHaveBeenCalledWith("/api/v24/circuit?funds=1&viewer=" + wallet, expect.anything());
    request.mockResolvedValueOnce(Response.json({ ...funds, ...legacy }));
    await checkFunds(legacy, wallet, 1);
    expect(request).toHaveBeenLastCalledWith("/api/circuit?funds=1&viewer=" + wallet, expect.anything());
  });
  it("detects a missing wallet and handles already-connected sessions", async () => {
    vi.stubGlobal("window", {});
    await expect(connectWallet(network)).rejects.toThrow("Install the Adena");
    const { adena } = setup();
    adena.AddEstablish.mockResolvedValue({ type: "ALREADY_CONNECTED" });
    await expect(connectWallet(network)).resolves.toBe(wallet);
  });
  it("rejects a broken checksum, wrong network, or switched account", async () => {
    const { adena } = setup();
    adena.GetAccount.mockResolvedValueOnce(account(wallet.slice(0, -1) + (wallet.endsWith("a") ? "b" : "a")));
    await expect(currentAccount("dev")).rejects.toThrow("invalid");
    adena.GetAccount.mockResolvedValueOnce(account(wallet, "onyx-1"));
    await expect(connectWallet(network)).rejects.toThrow("Switch Adena");
    adena.GetAccount.mockResolvedValueOnce(account(other));
    await expect(callRealm(network, wallet, "SubmitWork", args)).rejects.toThrow("account changed");
    expect(adena.DoContract).not.toHaveBeenCalled();
  });
  it("rechecks the signer after a signature prompt", async () => {
    const { adena } = setup();
    adena.GetAccount.mockResolvedValueOnce(account()).mockResolvedValueOnce(account(other));
    await expect(signNote(network, wallet, "review")).rejects.toThrow("account changed");
    await expect(signNote(network, wallet, "review")).resolves.toEqual({ signature: "proof" });
  });
  it("surfaces cancellation and connection timeouts", async () => {
    const { adena } = setup();
    adena.AddEstablish.mockResolvedValueOnce({ status: "FAIL", code: 4000 });
    await expect(connectWallet(network)).rejects.toThrow("cancelled");
    vi.useFakeTimers();
    adena.GetAccount.mockImplementationOnce(() => new Promise(() => {}));
    const result = expect(currentAccount("dev")).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(120_000);
    await result;
  });
});

describe("escrow signing", () => {
  it("builds one call, includes deposit cap and converts Adena's hash to hex", async () => {
    const { adena, request } = setup();
    const seal = [id, digest, "1234567890", "100"];
    await expect(callRealm(network, wallet, "Seal", seal, 100, funds.fee)).resolves.toBe("78".repeat(32));
    expect(request).toHaveBeenCalledWith("/api/circuit?funds=1&viewer=" + wallet, expect.objectContaining({ cache: "no-store" }));
    expect(adena.DoContract).toHaveBeenCalledExactlyOnceWith({
      networkInfo: { chainId: "dev", rpcUrl: network.rpc },
      messages: [{ type: "/vm.m_call", value: {
        caller: wallet, func: "Seal", pkg_path: network.realm, args: seal, send: "100ugnot", max_deposit: maxDeposit + "ugnot",
      } }],
    });
  });
  it("blocks signing with mainnet, untrusted RPCs, missing realm, or malformed calls", async () => {
    const { adena } = setup();
    for (const override of [{ chainId: "gnoland-1" }, { rpc: "https://example.org" }, { realm: "" }])
      await expect(callRealm({ ...network, ...override }, wallet, "SubmitWork", args)).rejects.toThrow();
    for (const amount of [0, 1.5, -1, Infinity])
      await expect(callRealm(network, wallet, "Seal", args, amount)).rejects.toThrow();
    await expect(callRealm(network, wallet, "SubmitWork", args, 1)).rejects.toThrow();
    await expect(callRealm(network, wallet, "SubmitWork", ["invalid", digest])).rejects.toThrow();
    expect(adena.DoContract).not.toHaveBeenCalled();
  });
  it("prevents stale network, fee, balance and RPC failures from reaching the wallet", async () => {
    const { adena, request } = setup();
    for (const change of [{ realm: network.realm + "/v2" }, { chainId: "onyx-1" }, { fee: 20001 }, { balance: maxDeposit }, { fee: -1 }]) {
      request.mockResolvedValueOnce(Response.json({ ...funds, ...change }));
      await expect(callRealm(network, wallet, "SubmitWork", args, 0, funds.fee)).rejects.toThrow();
    }
    request.mockRejectedValueOnce(new Error("offline"));
    await expect(callRealm(network, wallet, "SubmitWork", args)).rejects.toThrow("could not be checked");
    expect(adena.DoContract).not.toHaveBeenCalled();
  });
  it("rejects overlapping requests and releases the lock after a declined signature", async () => {
    const { adena } = setup();
    adena.DoContract.mockResolvedValueOnce({ status: "FAIL", code: 4000 });
    const first = callRealm(network, wallet, "SubmitWork", args);
    await expect(callRealm(network, wallet, "SubmitWork", args)).rejects.toThrow("already waiting");
    await expect(first).rejects.toThrow("cancelled");
    await expect(callRealm(network, wallet, "SubmitWork", args)).resolves.toBe("78".repeat(32));
    expect(adena.DoContract).toHaveBeenCalledTimes(2);
  });
  it("distinguishes failed execution from lost receipts and never repeats an ambiguous broadcast", async () => {
    const { adena } = setup();
    for (const error of [{ checkTx: { code: 1 } }, { deliverTx: { error: "failed" } }]) {
      adena.DoContract.mockResolvedValueOnce(success({ hash, ...error }));
      await expect(callRealm(network, wallet, "SubmitWork", args)).rejects.toThrow("chain rejected");
    }
    adena.DoContract.mockResolvedValueOnce(success({})).mockRejectedValueOnce(new Error("connection reset"));
    for (let n = 0; n < 2; n++)
      await expect(callRealm(network, wallet, "SubmitWork", args)).rejects.toBeInstanceOf(UnknownTransactionError);
    expect(adena.DoContract).toHaveBeenCalledTimes(4);
  });
});
