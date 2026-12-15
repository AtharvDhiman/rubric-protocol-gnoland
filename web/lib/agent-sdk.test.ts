import { describe, expect, it, vi } from "vitest";
import { RubricClient, type RubricVersion } from "./agent-sdk";
import { hashRubricHex, sha256Bytes, stableStringify, toHex } from "./hash";
import { onyxV24Realm } from "./onyx-v24";
import { onyxV25Realm } from "./realm-release";
import { onyxRPC } from "./server/rpc";

const id = "a".repeat(32);
const wallet = "g1" + "q".repeat(38);
const origin = "https://example.test";
const rubric = { title: "Check", clauses: ["Contains exact text: GO"] };
const task = {
  id, status: "OPEN", poster: wallet, worker: "", signer: "", method: "", amount: 100_000,
  deadline: 100, decidedAt: 0, confidence: 0, rubricHash: hashRubricHex(rubric),
  holdHash: "", verdictHash: "", submissionHash: "",
};
const network = { chainId: "onyx-1", realm: onyxV24Realm, rpc: onyxRPC, explorer: "https://onyx.testnets.gno.land" };
const legacy = { ...network, realm: network.realm.replace(/\/v24$/, "") };

describe("Rubric SDK deployment selection", () => {
  it.each(["V1", "V24", "V25"] as const)("routes %s reads and publication to a single deployment", async version => {
    const net = version === "V25" ? { ...network, realm: onyxV25Realm } : version === "V24" ? network : legacy;
    const root = version === "V1" ? "/api" : "/api/" + version.toLowerCase();
    const extended = version === "V1" ? "/api/v2" : root;
    const paths: string[] = [];
    const state = { task, feeBps: 200, receipts: [] };
    const client = new RubricClient(origin, async (url, init) => {
      const { pathname, searchParams } = new URL(String(url));
      paths.push(pathname);
      if (pathname.endsWith("/health")) return Response.json({ network: net.chainId, realm: net.realm, callable: true });
      if (pathname.endsWith("/proof") && searchParams.has("id")) {
        if (searchParams.has("verify")) return Response.json({ reference: { ...state, ...net, block: 10 } });
        return Response.json({ proof: { ...state, version: 1, network: net, generatedAt: new Date().toISOString(),
          evidence: { rubric, submission: null, hold: null, verdict: null } } });
      }
      if (init?.method === "POST") {
        expect(JSON.parse(String(init.body))).toEqual({ action: "submission", id, value: "GO" });
        return Response.json({ task });
      }
      return Response.json({ ready: true, network: net, task: { ...task, rubric }, tasks: [], profile: null,
        passport: { version: 2, wallet, ...net }, stats: { open: 1 } });
    }, version === "V1" ? {} : { version });
    expect(client.version).toBe(version);
    expect((await client.getCircuitHealth()).callable).toBe(true);
    await client.discover();
    await client.getProtocolStats();
    expect((await client.getBounty(id)).task?.id).toBe(id);
    const { bundle, checks } = await client.proof(id);
    expect(checks[0].status).toBe("matching");
    expect((await client.verifyProof(bundle)).missingReceipts).toEqual(["Seal"]);
    await client.searchProofs(id);
    await client.getReputation(wallet);
    expect((await client.getRacePassport(wallet)).passport.version).toBe(2);
    await client.getWorkflow(id);
    await client.getMilestones(id);
    await client.getVerifierProfile(wallet);
    await client.getVerifierQuorum(id);
    await client.getVerifierJobs(wallet);
    await client.getTelemetryMetrics();
    await client.getPodiumRankings();
    await client.getAgentScheduler(wallet);
    await client.getAgentProfile(wallet);
    await client.listAgents({ available: true, after: wallet });
    await client.getActivity();
    await client.getSession();
    await client.getTeams();
    await client.getVerificationRuns(id);
    await client.getVerifierOverview(wallet);
    await client.getRiskAnalysis();
    await client.getProviderHealth();
    await client.getRecommendations({ category: "Code" });
    expect(client.proofBadgeURL(id)).toBe(origin + extended + "/proof-badge?id=" + id);
    await client.publish(id, " GO ");
    expect(paths).toEqual([
      ...["circuit/health", "circuit", "circuit", "circuit", "proof", "proof", "proof", "proof"].map(r => root + "/" + r),
      ...["passport", "workflows", "workflows", "quorum", "quorum", "quorum", "metrics", "podium"].map(r => extended + "/" + r),
      ...["agents/jobs", "agents", "agents", "activity", "session", "teams", "runs", "verifiers", "risk", "ai/providers",
        "recommendations"].map(r => extended + "/" + r),
      root + "/circuit",
    ]);
  });

  it("rejects cross-realm and wrong-chain responses before prompting a wallet", async () => {
    const submit = vi.fn();
    for (const [version, net] of [
      ["V1", network], ["V24", legacy], ["V24", undefined], ["V24", { ...network, chainId: "gnoland-1" }],
      ["V25", network], ["V25", legacy], ["V24", { ...network, realm: onyxV25Realm }],
      ["V1", { ...network, realm: onyxV25Realm }],
    ] as const) {
      const client = new RubricClient(origin, async () => Response.json({
        ready: true, network: net, task: { ...task, rubric }, passport: { wallet, ...net },
      }), { version });
      await expect(client.submit(id, "GO", { submit })).rejects.toMatchObject({ code: "REALM_MISMATCH" });
      await expect(client.getRacePassport(wallet)).rejects.toMatchObject({ code: "REALM_MISMATCH" });
    }
    expect(submit).not.toHaveBeenCalled();
  });

  it("rejects wrong task IDs and malformed publication receipts", async () => {
    const fetcher = vi.fn(async () => Response.json({ network, task: { ...task, id: "b".repeat(32) } }));
    const client = new RubricClient(origin, fetcher, { version: "V24" });
    await expect(client.status(id)).rejects.toThrow("different bounty");
    await expect(client.getWorkflow(id)).rejects.toThrow("different bounty");
    expect(() => client.publish(id, "GO", "invalid")).toThrow("transaction hash");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each(["V1", "V24"] as const)("checks task, checksum and public visibility on %s archive exports", async version => {
    const endpoint = version === "V24" ? "/api/v24/evidence/manifests" : "/api/v2/evidence/manifests";
    const core = { version: 2, taskId: id, entries: [], manifests: [{ privacy: "public" }] };
    const archive = () => ({ ...core, archiveDigest: toHex(sha256Bytes(stableStringify(core))) });
    const good = archive();
    const read = vi.fn(async () => Response.json(good));
    const client = new RubricClient(origin, read, { version });
    expect((await client.inspectManifestAvailability(id)).taskId).toBe(id);
    expect(await client.exportPortableArchive(id, true)).toEqual(good);
    expect(read).toHaveBeenCalledWith(origin + endpoint + "?task=" + id + "&export=1&public=1", expect.anything());
    read.mockResolvedValueOnce(Response.json({ ...good, manifests: [] }));
    await expect(client.exportPortableArchive(id, true)).rejects.toThrow("integrity");
    core.manifests[0].privacy = "private";
    read.mockResolvedValueOnce(Response.json(archive()));
    await expect(client.exportPortableArchive(id, true)).rejects.toThrow("visibility");
    await expect(client.inspectManifestAvailability("f".repeat(32))).rejects.toThrow("different task");
  });

  it("normalizes hash searches and rejects invalid deployment, origin, timeout and paging options", async () => {
    const fetcher = vi.fn(async () => Response.json({ tasks: [], nextCursor: null }));
    const client = new RubricClient(origin, fetcher, { version: "V24" });
    await client.searchProofs("0x" + "A".repeat(64), id);
    expect(fetcher).toHaveBeenCalledWith(origin + "/api/v24/proof?q=" + "a".repeat(64) + "&cursor=" + id,
      expect.objectContaining({ redirect: "error" }));
    expect(() => client.listBounties({ cursor: id, sort: "reward" })).toThrow();
    expect(() => client.searchProofs("invalid")).toThrow();
    expect(() => new RubricClient(origin + "/api/v24")).toThrow();
    expect(() => new RubricClient(origin, fetcher, { timeoutMs: -1 })).toThrow();
    expect(() => new RubricClient(origin, fetcher, { version: "V0" as RubricVersion })).toThrow();
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
