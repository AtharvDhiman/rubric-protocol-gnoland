import { renderToStaticMarkup } from "react-dom/server";
import { usePathname } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import { BountyDestination, useCreationPrefix } from "@/components/BountyDestination";
import { DeveloperHub } from "@/components/DeveloperHub";
import { RaceGuide } from "@/components/RaceGuide";
import { useRealmPaths } from "./use-realm-paths";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));

function Destinations() {
  const { prefix, circuitApi } = useRealmPaths();
  return <>{useCreationPrefix(prefix)}/circuit?view=create {circuitApi}</>;
}

describe("bounty destinations", () => {
  it.each(["", "/v24", "/v25"])("changes only the creation route for %s when V25 is supported", prefix => {
    vi.mocked(usePathname).mockReturnValue(prefix + "/workbench");
    const api = "/api" + prefix + "/circuit";
    const current = prefix + "/circuit?view=create " + api;
    expect(renderToStaticMarkup(<Destinations />)).toBe(current);
    expect(renderToStaticMarkup(<BountyDestination v25={false}><Destinations /></BountyDestination>)).toBe(current);
    expect(renderToStaticMarkup(<BountyDestination v25><Destinations /></BountyDestination>))
      .toBe("/v25/circuit?view=create " + api);
  });

  it.each(["", "/v24", "/v25"])("opens live proof search from the hub and race guide for %s", prefix => {
    vi.mocked(usePathname).mockReturnValue(prefix + "/developers");
    const explorer = prefix + "/proof" + (prefix === "/v25" ? "?search=" : "");
    const payout = "/v24/proof/a42395a0b7c94dcd8500fcd9613397c6";
    expect(renderToStaticMarkup(<DeveloperHub />)).toContain('href="' + explorer + '"');
    const guide = renderToStaticMarkup(<RaceGuide circuit={prefix + "/circuit"} prefix={prefix} payout={payout} />);
    expect(guide).toContain('href="' + explorer + '"');
    expect(guide).toContain('href="' + payout + '"');
  });
});
