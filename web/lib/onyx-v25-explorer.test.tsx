import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v25/proof/route";
import { GET as badge } from "@/app/api/v25/proof-badge/route";
import { GET as oldBadge } from "@/app/api/v24/proof-badge/route";
import Explorer from "@/app/v25/proof/page";
import OriginalExplorer from "@/app/proof/page";
import V24Explorer from "@/app/v24/proof/page";
import Detail from "@/app/v25/proof/[id]/page";
import { onyxV25PanelId } from "./onyx-v25-panel";
import { onyxLegacyRealm, onyxV25Realm } from "./realm-release";
import { network } from "./server/realm-context";
import { onyxRPC } from "./server/rpc";
import { readPanelArchive } from "./server/onyx-v25-archive";
import * as proofs from "./server/proof";

const taskId = "a".repeat(32);
const get = (query: string) => GET(new Request("https://example.org/api/v25/proof?" + query));
const page = (params: { search?: string }) => Explorer({ searchParams: Promise.resolve(params) });
const detail = (id: string) => Detail({ params: Promise.resolve({ id }) });

describe("V25 proof explorer cutover", () => {
  beforeEach(() => {
    vi.stubEnv("RUBRIC_CHAIN_ID", "onyx-1").stubEnv("RUBRIC_RPC", onyxRPC)
      .stubEnv("RUBRIC_REALM", onyxLegacyRealm).stubEnv("RUBRIC_EXPLORER", "https://onyx.testnets.gno.land")
      .stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v24");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("keeps the pinned payout addressable without enabling live reads", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(renderToStaticMarkup(await page({}))).toContain("Five-minute vote timeline");
    await expect(detail(onyxV25PanelId)).rejects.toMatchObject({ digest: expect.stringContaining("/v25/proof") });
    await expect(detail(taskId)).rejects.toThrow(/404/);
    await expect(page({ search: "" })).rejects.toThrow(/404/);
    expect((await get("id=" + taskId)).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps the mainnet upload receipt separate from Onyx payouts, search results and bounty details", async () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v25");
    const realm = "gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit";
    const hash = "936D22128574E1DC6E95E8753E7F51FC8CD30B7BF8EFD946983ACC515ED8B6C9";
    const pages = [
      await OriginalExplorer({ searchParams: Promise.resolve({}) }),
      await V24Explorer({ searchParams: Promise.resolve({}) }),
      await page({ search: "" }),
      await page({}),
    ];
    for (const element of pages) {
      const html = renderToStaticMarkup(element);
      const receipt = html.match(/<section [^>]*id="mainnet"[^>]*>.*?<\/section>/s)?.[0] ?? "";
      expect(receipt).toContain("gnoland-1 · Block 2,331,374");
      expect(receipt).toContain("Onyx test GNOT");
      expect(receipt).toContain("Verify mainnet");
      expect(receipt).toContain('aria-label="Copy mainnet realm path"');
      expect(receipt).toContain(`<code>${realm}</code>`);
      expect(receipt).toContain(`href="https://${realm}"`);
      expect(receipt).toContain(`href="https://rpc.gno.land/tx?hash=0x${hash}"`);
        expect(receipt).toContain('href="https://rpc.gno.land/tx?hash=0x6782B31D6D974E563F959BF530B090F6A742B9E37F1BB897E78DC1D3F361378D"');
      expect(receipt).toContain(`href="https://gpas.gno.land/?path=${encodeURIComponent(realm)}"`);
      expect(receipt).not.toMatch(/<form|\/api\/|\/v25\/|\/v24\//);
    }
    expect(renderToStaticMarkup(await page({ search: "task" }))).not.toContain(hash);
    expect(renderToStaticMarkup(await detail(taskId))).not.toContain(hash);
  });

  it.each(["paused", "v25"])("links the listing, search and details only to V25 in %s mode", async release => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", release);
    expect(renderToStaticMarkup(await page({}))).toContain('href="/v25/proof?search="');
    const listing = renderToStaticMarkup(await page({ search: "" }));
    expect(listing).toContain('href="/v25/proof"');
    expect(listing).toContain('href="/v25/circuit"');
    expect(listing).not.toContain("/v24/");
    const search = renderToStaticMarkup(await page({ search: "  Finish line  " }));
    expect(search).toContain('action="/v25/proof"');
    expect(search).toContain('value="Finish line"');
    expect(renderToStaticMarkup(await detail(taskId))).toContain('href="/v25/proof?search="');
    await expect(detail("bad-id")).rejects.toThrow(/404/);
    await expect(detail(onyxV25PanelId)).rejects.toMatchObject({ digest: expect.stringContaining("/v25/proof") });
    const response = await get("id=" + onyxV25PanelId);
    expect(await response.json()).toMatchObject({
      proof: { network: { realm: onyxV25Realm }, task: { id: onyxV25PanelId, status: "SETTLED" } },
    });
  });

  it.each(["v24", "paused", "v25"])("uses the archived receipt hints only for the pinned ID in %s mode", async release => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", release);
    let observed;
    vi.spyOn(proofs, "proofReference").mockImplementation(async (id, hints) => {
      observed = { realm: network().realm, id, hints: hints?.length };
      return null;
    });
    const result = await get("verify=1&id=" + onyxV25PanelId);
    expect(result.status).toBe(404);
    expect(observed).toEqual({ id: onyxV25PanelId, realm: onyxV25Realm, hints: 9 });
    expect(network().realm).toBe(onyxLegacyRealm);
  });

  it("uses the archived payout only on V25 and requires a live transfer match for the badge", async () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v25");
    const db = vi.spyOn(proofs, "chainProof").mockResolvedValue(null);
    const { bundle, payout } = (await readPanelArchive())!;
    const request = new Request("https://example.org/api/v25/proof-badge?id=" + onyxV25PanelId);
    let matched = false;
    const recheck = vi.spyOn(proofs, "proofReference").mockImplementation(async (id, hints) => {
      expect(network().realm).toBe(onyxV25Realm);
      expect(id).toBe(onyxV25PanelId);
      expect(hints).toEqual(bundle.receipts);
      return {
        realm: onyxV25Realm, chainId: "onyx-1", block: payout.height, feeBps: bundle.feeBps,
        task: bundle.task, panel: bundle.panel,
        receipts: bundle.receipts.map(row => row.method === "RecordVerdict" ? { ...row, transfersMatch: matched } : row),
      };
    });
    expect((await badge(request)).status).toBe(409);
    matched = true;
    const response = await badge(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/image\/png/);
    expect(db).not.toHaveBeenCalled();
    expect((await oldBadge(new Request(request.url.replace("/v25/", "/v24/")))).status).toBe(404);
    expect((await badge(new Request(request.url.replace(onyxV25PanelId, taskId)))).status).toBe(404);
    expect(db).toHaveBeenCalledTimes(2);
    expect(recheck).toHaveBeenCalledTimes(2);
  });

  it("scopes live proof lookups and rejects ambiguous IDs and endpoint overrides", async () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v25");
    const reads: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(input);
      if (url.pathname === "/status") return Response.json({ result: { node_info: { network: "onyx-1" },
        sync_info: { catching_up: false, latest_block_height: "1872153", latest_block_time: "2026-12-15T06:58:14Z" } } });
      const path = Buffer.from(url.searchParams.get("data")!.slice(2), "hex").toString();
      reads.push(path);
      const data = path === onyxV25Realm ? { path, status: "live" } : null;
      return Response.json({ result: { response: { ResponseBase: { Data: Buffer.from(JSON.stringify(data)).toString("base64") } } } });
    });
    for (const query of ["rpc=https://example.org", "realm=" + onyxLegacyRealm, "id=" + onyxV25PanelId]) {
      expect((await get("id=" + taskId + "&" + query)).status).toBe(400);
    }
    expect(reads).toEqual([]);
    expect(await (await get("q=" + taskId)).json()).toEqual({ tasks: [], nextCursor: null });
    expect((await get("id=" + taskId)).status).toBe(404);
    expect(reads).toEqual([onyxV25Realm, onyxV25Realm + ":task/" + taskId, onyxV25Realm, onyxV25Realm + ":task/" + taskId]);
    expect(network().realm).toBe(onyxLegacyRealm);
  });
});
