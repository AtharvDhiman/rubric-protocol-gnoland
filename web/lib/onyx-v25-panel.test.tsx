import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v25/proof/route";
import { ProofExplorer } from "@/components/ProofExplorer";
import { onyxV24PanelId, onyxV24Realm } from "./onyx-v24";
import { onyxV25PanelId, panelArchive } from "./onyx-v25-panel";
import { disputed, settled } from "./panel-proof.fixture";
import { onyxV25Realm } from "./proof";
import { inOnyxV25Archive, network } from "./server/realm-context";
import { readPanelArchive } from "./server/onyx-v25-archive";
import { onyxRPC } from "./server/rpc";

function onyx() {
  vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v24");
  vi.stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_RPC", onyxRPC)
    .stubEnv("RUBRIC_REALM", onyxV24Realm.replace(/\/v24$/, ""))
    .stubEnv("RUBRIC_EXPLORER", "https://onyx.testnets.gno.land");
}

const verify = (query: string) => GET(new Request("https://example.org/api/v25/proof?" + query));
const params = "id=" + onyxV25PanelId + "&verify=1";

describe("V25 read-only proof archive", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("loads the paid V25 record and checks the actual reveal boundary and deciding receipt", async () => {
    onyx();
    const record = await readPanelArchive();
    expect(record).not.toBeNull();
    const { bundle, opensAt, dispute, payout } = record!;
    expect(opensAt / 1000 - Math.floor(dispute.time / 1000)).toBe(300);
    expect(bundle.receipts).toHaveLength(9);
    expect(bundle.receipts.filter(r => r.method === "RevealPanelVote" && r.time >= opensAt)).toHaveLength(2);
    expect(payout.hash).toBe("68c167d8b1a666f0a4c9ab9cc70ae3a20bdde00ba5115a2afac3ac38f04c3aee");
    expect(panelArchive({ ...bundle, receipts: bundle.receipts.filter(r => r.method !== "CommitPanelVote") })).toBeNull();
    expect(panelArchive({ ...bundle, evidence: { ...bundle.evidence, submission: "altered" } })).toBeNull();
  });

  it("keeps the existing reviewer panel and hides the V25 link when the export is unavailable", () => {
    const original = renderToStaticMarkup(<ProofExplorer v24 />);
    expect(original).toContain("/v24/proof/" + onyxV24PanelId);
    expect(original).not.toContain("/v25/proof");
    expect(renderToStaticMarkup(<ProofExplorer showPanelArchive />)).toContain("/v25/proof");
    expect(panelArchive(null)).toBeNull();
    expect(panelArchive(disputed())).toBeNull();
    expect(panelArchive(settled())).toBeNull();
  });

  it("leaves other realm reads untouched during and after a V25 check", async () => {
    onyx();
    const before = network();
    const reading = inOnyxV25Archive(async () => { await Promise.resolve(); return network(); });
    expect(network()).toEqual(before);
    expect(await reading).toEqual({ ...before, realm: onyxV25Realm });
    expect(network()).toEqual(before);
  });

  it("rejects other networks, task IDs and RPC overrides before requesting any blocks", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    vi.stubEnv("RUBRIC_CHAIN_ID", "dev");
    expect(await readPanelArchive()).toBeNull();
    expect((await verify(params)).status).toBe(503);
    onyx();
    expect((await verify(params + "&rpc=https://example.org")).status).toBe(400);
    expect((await verify("id=" + onyxV24PanelId + "&verify=1")).status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
