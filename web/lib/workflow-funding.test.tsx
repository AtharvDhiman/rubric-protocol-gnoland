import { usePathname } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkV25Reviewers, WorkflowFunding } from "@/components/WorkflowFunding";
import type { RealmConfig } from "./circuit";
import { onyxV24Realm } from "./onyx-v24";
import { onyxAdmin, onyxLegacyRealm, onyxOperator, onyxV25Realm } from "./realm-release";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function fundingForm(realm: string, paused = false, fundingError?: string) {
  const prefix = realm === onyxV25Realm ? "/v25" : realm === onyxV24Realm ? "/v24" : "";
  vi.mocked(usePathname).mockReturnValue(prefix + "/workflows");
  const config: RealmConfig = {
    admin: onyxAdmin, verifier: onyxOperator, feeRecipient: onyxAdmin, maxBounty: 100_000,
    paused, feeBps: 200, grace: 604800, panelCommitSeconds: realm === onyxV25Realm ? 300 : 43200,
  };
  return renderToStaticMarkup(<WorkflowFunding
    network={{ realm, chainId: "onyx-1", rpc: "", explorer: "" }}
    wallet={onyxAdmin} config={config} now={1_800_000_000} onFunded={vi.fn()} fundingError={fundingError} />);
}

describe("Onyx workflow funding controls", () => {
  it("checks each reviewer on V25 before funding and rejects a V24 grant", async () => {
    const members = ["first", "second", "third"];
    const check = vi.fn();
    vi.stubGlobal("fetch", check);
    const state = (reviewer: boolean, realm = onyxV25Realm) =>
      Response.json({ reviewer, network: { chainId: "onyx-1", realm } });
    check.mockImplementation(() => state(true));
    await expect(checkV25Reviewers(members)).resolves.toBeUndefined();
    expect(check.mock.calls.map(args => args[0])).toEqual(members.map(m => "/api/v25/workflows?viewer=" + m));
    check.mockReturnValueOnce(state(true)).mockReturnValueOnce(state(false));
    await expect(checkV25Reviewers(members)).rejects.toThrow(/Reviewer 2 is not enabled/);
    check.mockReturnValueOnce(state(true, onyxV24Realm));
    await expect(checkV25Reviewers(members)).rejects.toThrow(/Onyx V25 realm/);
  });

  it.each(["paused", "v25"])("keeps recovery without new deposits on retired realms during %s", release => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", release);
    for (const realm of [onyxLegacyRealm, onyxV24Realm]) {
      const html = fundingForm(realm);
      expect(html).not.toContain("Approve terms and fund in Adena");
      expect(html).toContain("Publish saved criteria");
      expect(html).toContain("Download backup");
    }
  });

  it("lets V25 users draft and recover while chain or server funding is paused", () => {
    vi.stubEnv("NEXT_PUBLIC_RUBRIC_ONYX_RELEASE", "v25");
    for (const html of [fundingForm(onyxV25Realm, true), fundingForm(onyxV25Realm, false, "Unavailable")]) {
      expect(html).toContain("Participation or escrow type");
      expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Approve terms and fund in Adena/);
      expect(html).toContain("Publish saved criteria");
    }
    expect(fundingForm(onyxV25Realm)).toMatch(/<button type="submit" class="button primary">Approve terms and fund in Adena/);
  });
});
