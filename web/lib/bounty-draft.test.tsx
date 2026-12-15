import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BountyDraft } from "../components/BountyDraft";
import { FundingPreview } from "../components/BountyPreflight";
import { bountyQuote, evidenceRoute } from "./bounty-preflight";
import { parseRubric, type RealmConfig } from "./circuit";
import { linkedTemplate, racingTemplates } from "./templates";

const config: RealmConfig = {
  admin: "admin", verifier: "verifier", feeRecipient: "treasury",
  maxBounty: 100_000, paused: false, feeBps: 200, grace: 604800, challengeWindow: 86400,
};
const draft = {
  title: "Check a lap report", category: "Verification", amount: "0.1", challenge: false,
  deadline: "2026-06-04T10:00", clauses: "Contains exact text: VIOLET\nExplain the slow lap.",
};
const serverTime = new Date("2026-06-03T10:00").getTime() / 1000;

function render(overrides: Partial<typeof draft> = {}, prefix = "/v24") {
  const current = { ...draft, ...overrides };
  return renderToStaticMarkup(<BountyDraft draft={current} config={config}
    quote={bountyQuote(current.amount, config.maxBounty, config.feeBps)}
    setDraft={() => {}} setNotice={() => {}} prefix={prefix} serverTime={serverTime} />);
}

describe("bounty draft controls", () => {
  it.each([
    ["pit-wall", "model", "1 Literal · 3 Semantic"],
    ["stewards", "visual", "2 Semantic · 1 Reviewer"],
    ["lap-times", "rules", "7 CSV"],
  ])("prefills only the editable %s brief with the appropriate checks", (id, route, summary) => {
    const fields = linkedTemplate(id);
    const template = racingTemplates.find(item => item.id === id)!;
    expect(fields).toEqual({ title: template.title, clauses: template.clauses.join("\n") });
    const rubric = parseRubric({ title: fields.title, clauses: fields.clauses.split("\n") });
    expect(rubric?.clauses).toEqual(template.clauses);
    expect(evidenceRoute(rubric!.clauses)).toBe(route);
    const markup = render({ ...fields, amount: "", deadline: "" });
    expect(markup).toContain("2 / 4 fields");
    expect(markup).toContain('label="Motorsport"');
    expect(markup).toContain(`selected="">${template.name}</option>`);
    expect(markup).toContain(summary);
  });

  it("ignores unknown links and preserves the general template list", () => {
    for (const id of [null, "", "constructor", "pit-wall&amount=0.1", "PIT WALL"]) {
      expect(linkedTemplate(id)).toEqual({ title: "", clauses: "" });
    }
    expect(render()).toContain(">Documentation</option>");
  });

  it("reports field readiness without implying wallet or approval status", () => {
    const ready = render();
    expect(ready).toContain("4 / 4 fields");
    expect(ready).toContain('href="/v24/workbench"');
    expect(ready).toContain("1 Literal · 1 Semantic");
    expect(ready).not.toContain("Ready to sign");
    expect(ready).not.toContain('type="submit"');
    const empty = render({ title: "   ", amount: "", clauses: "\n ", deadline: "" }, "");
    expect(empty).toContain('href="/workbench"');
    expect(empty).toContain("0 / 4 fields");
    expect(empty).not.toContain("Check types");
  });

  it("classifies normalized nonblank lines and identifies visual inspection separately", () => {
    const markup = render({ clauses: "\r\nContains  exact text: image\n\n  Provide a screenshot.\nCSV rows: 2\nDescribe the result." });
    expect(markup).toContain("4 / 8");
    expect(markup).toContain("1 Literal · 1 Reviewer · 1 CSV · 1 Semantic");
    expect(markup).toContain("Edit criterion 2, Reviewer. Provide a screenshot.");
  });

  it("shows invalid criteria, amount and server-relative deadlines as incomplete", () => {
    for (const clauses of ["a".repeat(281), "x\n".repeat(9), " ".repeat(2001) + "x"]) {
      const markup = render({ clauses, amount: "0.100001", deadline: "2026-06-03T10:00" });
      expect(markup).toContain("1 / 4 fields");
      expect(markup).toContain("Criteria, incomplete");
      expect(markup).toContain("Choose a future time within 30 days.");
    }
    expect(render({ deadline: "2026-07-03T10:00" })).toContain("Deadline, complete");
    expect(render({ deadline: "2026-07-03T10:01" })).toContain("Deadline, incomplete");
  });

  it("uses the real rounded payout share, even when no whole ugnot fee is due", () => {
    const preview = (amount: string) => renderToStaticMarkup(<FundingPreview config={config} address="" funds={null}
      quote={bountyQuote(amount, config.maxBounty, config.feeBps)} challenge={false} criteria={[]} />);
    expect(preview("0.1")).toContain("width:98%");
    expect(preview("0.000049")).toContain("width:100%");
    expect(preview("0.2")).not.toContain("width:");
  });
});
