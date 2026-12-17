import { bech32 } from "@scure/base";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onyxV24Realm } from "./onyx-v24";
import { onyxV25Realm, onyxLegacyRealm } from "./realm-release";
import { checkFunds, callRealm, connectWallet, currentAccount, signNote, UnknownTransactionError } from "./adena";
import { maxDeposit } from "./circuit";
import { mainnetNetwork } from "./realm-paths";

const wallet = bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(2)));
const other = bech32.encode("g", bech32.toWords(new Uint8Array(20).fill(3)));
const network = { chainId: "dev", rpc: "http://localhost:26657", realm: "gno.land/r/demo/proofcircuit/v24", explorer: "" };
const v24 = { chainId: "onyx-1", rpc: "https://rpc.onyx.testnets.gno.land", realm: onyxV24Realm, explorer: "" };
const legacy = { ...v24, realm: onyxLegacyRealm };
const v25 = { ...v24, realm: onyxV25Realm };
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
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("dedicated mainnet wallet", () => {
  const seal = [...args, String(Math.floor(Date.now() / 1000) + 3600), "100000"];
  const quote = { ...mainnetNetwork, viewer: wallet, fee: 22_000, balance: 1_122_000, funding: true };
  it("binds a human decision to the fresh held submission and never sends coins", async () => {
    const { adena, request } = setup();
    const review = { id, submission: digest };
    const verdict = [id, digest, "c".repeat(64), "false", "100"];
    adena.GetAccount.mockResolvedValue(account(wallet, "gnoland-1"));
    for (const changed of [[...verdict.slice(0, 4), "99"], [...verdict, ""], [id, digest, "bad", "true", "100"],
      [id, digest, digest, "yes", "100"]])
      await expect(callRealm(mainnetNetwork, wallet, "RecordVerdict", changed, 0, quote.fee)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    for (const mismatch of [undefined, { ...review, id: "b".repeat(32) }, { ...review, submission: "d".repeat(64) }]) {
      request.mockResolvedValueOnce(Response.json({ ...quote, funding: false, review: mismatch }));
      await expect(callRealm(mainnetNetwork, wallet, "RecordVerdict", verdict, 0, quote.fee)).rejects.toThrow(/reviewer/);
    }
    expect(adena.DoContract).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(Response.json({ ...quote, funding: false, review }));
    await callRealm(mainnetNetwork, wallet, "RecordVerdict", verdict, 0, quote.fee);
    expect(request).toHaveBeenLastCalledWith("/api/mainnet/circuit?funds=1&viewer=" + wallet +
      "&method=RecordVerdict&id=" + id + "&submission=" + digest, expect.anything());
    expect(adena.DoContract).toHaveBeenCalledWith({
      messages: [{ type: "/vm.m_call", value: { caller: wallet, pkg_path: mainnetNetwork.realm, func: "RecordVerdict",
        args: verdict, send: "", max_deposit: "500000ugnot" } }],
      networkInfo: { chainId: "gnoland-1", rpcUrl: mainnetNetwork.rpc },
    });
  });
  it("matches the reviewed transaction and checks preflight again without falling back to Onyx", async () => {
    const { adena, request } = setup();
    adena.GetAccount.mockResolvedValue(account(wallet, "gnoland-1"));
    for (const [func, values, amount] of [
      ["Seal", seal, 100000], ["SubmitWork", args, 0], ["Reclaim", [id], 0],
    ] as const) {
      request.mockResolvedValueOnce(Response.json({ ...quote, funding: amount > 0 }));
      await callRealm(mainnetNetwork, wallet, func, [...values], amount, quote.fee);
      expect(request).toHaveBeenLastCalledWith("/api/mainnet/circuit?funds=1&viewer=" + wallet +
        (amount ? "&funding=1" : "") + "&method=" + func + "&id=" + id, expect.objectContaining({ cache: "no-store" }));
      expect(adena.DoContract).toHaveBeenLastCalledWith({
        messages: [{ type: "/vm.m_call", value: {
          caller: wallet, pkg_path: mainnetNetwork.realm, func, args: values,
          send: amount ? "100000ugnot" : "", max_deposit: amount ? "1000000ugnot" : "500000ugnot",
        }}],
        networkInfo: { chainId: "gnoland-1", rpcUrl: mainnetNetwork.rpc },
      });
    }
  });
  it("rejects changes to network, quote, signer, action, deadline and spend before a wallet request", async () => {
    const { adena, request } = setup();
    for (const override of [{ rpc: "https://rpc.onyx.testnets.gno.land" }, { realm: onyxV25Realm }, { explorer: "" }])
      await expect(checkFunds({ ...mainnetNetwork, ...override }, wallet, 100)).rejects.toThrow();
    for (const [func, values, amount] of [
      ["RecordVerdict", args, 0], ["SetLimits", args, 0], ["SubmitWork", [id, ""], 0],
      ["Seal", [...args, "1000000000", "100"], 100], ["Seal", seal, 1], ["Seal", [...seal.slice(0, 3), "100001"], 100001],
    ] as const) await expect(callRealm(mainnetNetwork, wallet, func, [...values], amount, quote.fee)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    for (const change of [{ viewer: other }, { fee: 22001 }, { balance: quote.balance - 1 }, { funding: false }, {}]) {
      request.mockResolvedValueOnce(Response.json({ ...quote, ...change }));
      await expect(callRealm(mainnetNetwork, wallet, "Seal", seal, 100000, quote.fee)).rejects.toThrow();
    }
    expect(adena.DoContract).not.toHaveBeenCalled();
  });
});

describe("Adena account and signatures", () => {
  it("binds V24 funding to the exact Onyx package and rejects a legacy response", async () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v24");
    const { request } = setup();
    request.mockResolvedValueOnce(Response.json({ ...funds, ...legacy }));
    await expect(checkFunds(v24, wallet, 1)).rejects.toThrow("realm changed");
    expect(request).toHaveBeenCalledWith("/api/v24/circuit?funds=1&viewer=" + wallet + "&funding=1", expect.anything());
    request.mockResolvedValueOnce(Response.json({ ...funds, ...legacy }));
    await checkFunds(legacy, wallet, 1);
    expect(request).toHaveBeenLastCalledWith("/api/circuit?funds=1&viewer=" + wallet + "&funding=1", expect.anything());
  });
  it.each(["paused", "v25"])("disables all old deposits under %s while preserving original zero-value calls", async release => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", release);
    const { adena, request } = setup();
    for (const net of [legacy, v24]) {
      for (const fn of ["Seal", "SealWithChallenge", "SealWorkflow", "SealProject", "SealWithQuorum", "SealWithPanel"])
        await expect(callRealm(net, wallet, fn, args, 100)).rejects.toThrow("closed to new bounties");
    }
    if (release === "paused") await expect(callRealm(v25, wallet, "Seal", args, 100)).rejects.toThrow("paused");
    expect(request).not.toHaveBeenCalled();
    expect(adena.DoContract).not.toHaveBeenCalled();
    adena.GetAccount.mockResolvedValue(account(wallet, "onyx-1"));
    for (const [net, endpoint, method] of [
      [legacy, "/api/circuit", "Reclaim"], [v24, "/api/v24/circuit", "RevealPanelVote"],
      [v25, "/api/v25/circuit", "SubmitWork"],
    ] as const) {
      request.mockResolvedValueOnce(Response.json({ ...funds, ...net }));
      await callRealm(net, wallet, method, args);
      expect(request).toHaveBeenLastCalledWith(endpoint + "?funds=1&viewer=" + wallet, expect.anything());
      expect(adena.DoContract).toHaveBeenLastCalledWith(expect.objectContaining({
        messages: [{ type: "/vm.m_call", value: expect.objectContaining({ pkg_path: net.realm, send: "", func: method }) }],
      }));
    }
  });
  it("rechecks the V25 deposit request at signing and refuses an inactive or mismatched realm", async () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v25");
    const { adena, request } = setup();
    adena.GetAccount.mockResolvedValue(account(wallet, "onyx-1"));
    request.mockResolvedValueOnce(Response.json({ ...funds, ...v25 }))
      .mockResolvedValueOnce(Response.json({ error: "Funding paused" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ...funds, ...v24 }));
    const quote = await checkFunds(v25, wallet, 100);
    await expect(callRealm(v25, wallet, "Seal", args, 100, quote.fee)).rejects.toThrow("Funding paused");
    await expect(callRealm(v25, wallet, "Seal", args, 100)).rejects.toThrow("realm changed");
    expect(adena.DoContract).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(Response.json({ ...funds, ...v25 }));
    await callRealm(v25, wallet, "Seal", args, 100);
    expect(request).toHaveBeenCalledTimes(4);
    expect(request).toHaveBeenLastCalledWith("/api/v25/circuit?funds=1&viewer=" + wallet + "&funding=1", expect.anything());
    expect(adena.DoContract).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      messages: [{ type: "/vm.m_call", value: expect.objectContaining({ pkg_path: onyxV25Realm, send: "100ugnot" }) }],
    }));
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
