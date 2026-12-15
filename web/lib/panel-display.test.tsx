import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PanelProgress, panelTiming } from "../components/PanelProgress";
import { PanelTerms } from "../components/WorkflowFunding";
import { panelVoteAction } from "../components/BountyWorkflows";
import { Certificate, ProofExplorer } from "../components/ProofExplorer";
import { disputed, settled, wallets } from "./panel-proof.fixture";
import { replayEvents } from "./race-replay";
import type { Panel } from "./workflow";

const panel: Panel = {
  status: "DISPUTED", quorum: 2, commitUntil: 1_800_000_000, revealUntil: 1_800_100_000,
  members: ["a", "b", "c"].map((wallet, i) => ({ wallet, committed: i < 2, revealed: false })),
};
const active = { status: panel.status, method: "" as const, decidedAt: 0 };

describe("Panel voting proof", () => {
  it("shows the active realm's commit duration separately from the proposal challenge period", () => {
    const current = renderToStaticMarkup(<PanelTerms config={{ challengeWindow: 86400, panelCommitSeconds: 300 }} />);
    expect(current).toContain("24 hours");
    expect(current).toContain("5 minutes");
    expect(current).not.toContain("12 hours");
    expect(renderToStaticMarkup(<PanelTerms config={{ challengeWindow: 86400 }} />)).toContain("12 hours");
    const short = { ...panel, commitSeconds: 300 };
    const progress = renderToStaticMarkup(<PanelProgress panel={short} task={active} live
      observedAt={panel.commitUntil - 300} passportBase="/passport" />);
    expect(progress).toContain("5 minutes");
    expect(progress).toContain("00:05:00");
    expect(progress).toContain('href="/passport/a"');
    expect(progress).toContain(new Date(panel.commitUntil * 1000).toISOString());
  });

  it("allows only the correct action for the current chain time and eligible reviewer", () => {
    const { network, task, panel: original } = disputed();
    const panel = { ...original!, commitSeconds: 300 };
    const state = { network, task, panel, version: "rubric-workflow-v1", reviewer: true, now: panel.commitUntil - .1,
      config: { admin: "admin", feeRecipient: "fees", verifier: "verifier", feeBps: 200, grace: 604800, maxBounty: 100000, paused: false } };
    const reveal = { ...state, now: panel.commitUntil };
    expect(panelVoteAction(state, wallets[2])).toBe("commit");
    expect(panelVoteAction(state, wallets[0])).toBeNull();
    expect(panelVoteAction(reveal, wallets[2])).toBeNull();
    expect(panelVoteAction(reveal, wallets[0])).toBe("reveal");
    expect(panelVoteAction({ ...reveal, now: panel.revealUntil }, wallets[0])).toBeNull();
    expect(panelVoteAction({ ...state, now: undefined }, wallets[2])).toBeNull();
    expect(panelVoteAction({ ...reveal, reviewer: false }, wallets[0])).toBeNull();
    expect(panelVoteAction({ ...reveal, config: { ...state.config, verifier: wallets[0] } }, wallets[0])).toBeNull();
    expect(panelVoteAction({ ...reveal, task: { ...task, status: "SETTLED" } }, wallets[0])).toBeNull();
    expect(panelVoteAction({ ...reveal, network: { ...network, chainId: "gnoland-1" } }, wallets[0])).toBeNull();
    panel.members[0].revealed = true;
    expect(panelVoteAction(reveal, wallets[0])).toBeNull();
  });

  it("uses the exact contract boundaries and waits for chain time", () => {
    expect(panelTiming(panel)).toBeNull();
    expect(panelTiming({ ...panel, commitUntil: 0, status: "PROPOSED" }, panel.commitUntil)).toBeNull();
    expect(panelTiming(panel, panel.commitUntil - 1)).toEqual({ phase: "commit", seconds: 1 });
    expect(panelTiming(panel, panel.commitUntil - .123)).toEqual({ phase: "commit", seconds: 1 });
    expect(panelTiming(panel, panel.commitUntil)).toEqual({ phase: "reveal", seconds: 100_000 });
    expect(panelTiming(panel, panel.revealUntil)).toEqual({ phase: "expired", seconds: 0 });
    expect(panelTiming({ ...panel, status: "SETTLED" }, panel.commitUntil)).toBeNull();
  });

  it("distinguishes committed votes, reveals, matching votes and elapsed deadlines", () => {
    const view = (observedAt: number) => renderToStaticMarkup(<PanelProgress
      panel={panel} task={active} live observedAt={observedAt} onRefresh={() => {}} />);
    const commit = view(panel.commitUntil - 43_200);
    for (const text of ["Commit window", "2 / 3", "0 / 3", "2 matching votes", "12:00:00", "Refresh panel",
      new Date(panel.commitUntil * 1000).toISOString(), new Date(panel.revealUntil * 1000).toISOString()])
      expect(commit).toContain(text);
    expect(commit).not.toMatch(/Payout approved|Refund decided/);
    expect(view(panel.commitUntil)).toContain("Reveal window");
    expect(view(panel.commitUntil)).toContain("27:46:40");
    expect(view(panel.revealUntil)).toContain("Escrow remains locked until reclaimed");
    expect(view(panel.revealUntil)).not.toContain('role="timer"');
  });

  it("keeps imports static and guards against contradictory member records", () => {
    const archive = (record: Panel) => renderToStaticMarkup(<PanelProgress
      panel={record} task={active} live={false} observedAt={panel.commitUntil - 5} onRefresh={() => {}} />);
    expect(archive(panel)).toContain("Imported snapshot");
    expect(archive(panel)).not.toMatch(/Refresh panel|Chain snapshot/);
    expect(archive(panel)).not.toContain('role="timer"');
    expect(archive({ ...panel, status: "SETTLED" })).toContain("inconsistent");
    expect(archive({ ...panel, members: panel.members.map(m => ({ ...m, revealed: true })) })).toContain("inconsistent");
    expect(archive({ ...panel, revealUntil: Number.MAX_SAFE_INTEGER })).toContain("Unavailable");
  });

  it("links the panel from the V24 index without hardcoding an outcome", () => {
    const output = renderToStaticMarkup(<ProofExplorer v24 />);
    expect(output).toContain('href="/v24/proof/e9a499ab4a696b75b8ef3d2fb387c47b"');
    expect(output).not.toMatch(/Commit window|Payout approved|Refund decided/);
    expect(renderToStaticMarkup(<ProofExplorer />)).not.toContain("View voting proof");
  });

  it("shows disputed proof receipts without revealing a result and flags incomplete exports", () => {
    const bundle = disputed();
    const output = renderToStaticMarkup(<Certificate bundle={bundle} live />);
    expect(output).toContain("Reviewer vote committed");
    expect(output).toContain("00:08:21");
    expect(output).not.toMatch(/Reviewer vote revealed|Payout approved|Refund decided|Panel receipts are incomplete/);
    bundle.receipts.pop();
    const imported = renderToStaticMarkup(<Certificate bundle={bundle} live={false} />);
    expect(imported).toContain("Panel receipts are incomplete");
    expect(imported).not.toContain("00:08:21");
  });

  it.each([true, false])("orders the deciding reveal before the verdict and shows one transfer, approved=%s", approved => {
    const bundle = settled(approved);
    bundle.receipts.reverse();
    const events = replayEvents(bundle);
    expect(events.slice(-2).map(event => event.title)).toEqual(["Reviewer vote revealed", "Verdict confirmed"]);
    const output = renderToStaticMarkup(<Certificate bundle={bundle} live />);
    expect(output).toContain(approved ? "Payout approved" : "Refund decided");
    expect(output).toContain("The deciding reveal and verdict share this transaction.");
    expect(output).toContain(new Date(bundle.task.decidedAt * 1000).toISOString());
    expect(output.split(approved ? "0.98 GNOT paid" : "1 GNOT refunded")).toHaveLength(2);
    expect(output).not.toContain("Refresh panel");
    expect(output).not.toContain('role="timer"');
  });
});
