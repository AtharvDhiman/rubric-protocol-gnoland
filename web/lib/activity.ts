import * as z from "zod";
import type { Receipt, Task } from "./circuit";
import { categories } from "./hash";
import type { Panel, Workflow } from "./workflow";

export const activityPreferences = z.strictObject({
  lifecycle: z.boolean(),
  deadline: z.boolean(),
  categories: z.array(z.enum(categories)).max(categories.length).refine(items => new Set(items).size === items.length),
});
export type ActivityPreferences = z.infer<typeof activityPreferences>;
export const defaultActivityPreferences: ActivityPreferences = { lifecycle: true, deadline: true, categories: [] };
export const activityKinds = {
  match: "New bounty in a watched category",
  deadline: "Submission window closes within 24 hours",
  submission: "Work commitment confirmed",
  hold: "Verification referred to human review",
  proposal: "Verdict proposed",
  dispute: "Dispute opened",
  settlement: "Payout confirmed",
  refund: "Refund confirmed",
  application: "Worker application received",
  assigned: "You were selected for a bounty",
  reservation_expired: "A worker reservation expired",
  revision: "Independent reviewer requested a revision",
  team_consent: "Team escrow needs your consent",
  panel_commit: "A panel vote commitment is due",
  panel_reveal: "A panel vote reveal is due",
} as const;
export type ActivityKind = keyof typeof activityKinds;
export type Notice = { id: string; task: string; kind: ActivityKind; delivered_at: number; read_at: number | null };
export type NoticeInput = { task: string; kind: ActivityKind; instance?: string };
export const noticeId = /^[a-f0-9]{32}:(match|deadline|submission|hold|proposal|dispute|settlement|refund|application|assigned|reservation_expired|revision|team_consent|panel_commit|panel_reveal)(?::[a-z0-9]{1,40})?$/;
export const activityRetention = 90 * 86400_000;

export function taskNotices(tasks: Task[], receipts: Receipt[], wallet: string, prefs: ActivityPreferences, now: number) {
  const notices: NoticeInput[] = [];
  for (const task of tasks) {
    if (task.poster !== wallet && task.worker !== wallet) continue;
    if (prefs.deadline && task.status === "OPEN" && task.deadline * 1000 > now && task.deadline * 1000 <= now + 86400_000)
      notices.push({ task: task.id, kind: "deadline" });
    if (!prefs.lifecycle) continue;
    const kinds = new Set<ActivityKind>();
    for (const receipt of receipts) {
      if (receipt.task !== task.id || receipt.time < now - activityRetention) continue;
      if (receipt.method === "SubmitWork") kinds.add("submission");
      if (receipt.method === "RecordHold") kinds.add("hold");
      if (receipt.method === "ProposeVerdict" && receipt.commitment === task.proposedHash) kinds.add("proposal");
      if (receipt.method === "OpenDispute") kinds.add("dispute");
    }
    if (task.decidedAt * 1000 >= now - activityRetention) {
      if (task.status === "SETTLED") kinds.add("settlement");
      if (task.status === "REFUNDED") kinds.add("refund");
    }
    for (const kind of kinds) notices.push({ task: task.id, kind });
  }
  return notices;
}

export function candidateNotices(task: Task, workflow: Workflow | null, panel: Panel | null, wallet: string,
  prefs: ActivityPreferences, now: number) {
  const notices: NoticeInput[] = [];
  if (workflow && prefs.lifecycle) {
    if (task.poster === wallet && task.status === "OPEN") {
      for (const app of workflow.applications.filter(item => item.status === "pending")) {
        notices.push({ task: task.id, kind: "application", instance: app.wallet });
      }
    }
    if (workflow.selected && (workflow.selected === wallet || task.poster === wallet) && task.status === "OPEN") {
      const instance = String(workflow.reservedUntil);
      if (workflow.reservedUntil > now && workflow.selected === wallet)
        notices.push({ task: task.id, kind: "assigned", instance });
      if (workflow.reservedUntil && workflow.reservedUntil <= now)
        notices.push({ task: task.id, kind: "reservation_expired", instance });
    }
    const revision = workflow.revisions.at(-1);
    if (task.status === "HELD" && task.worker === wallet && revision?.after === "" && now < workflow.revisionUntil)
      notices.push({ task: task.id, kind: "revision", instance: String(workflow.revisions.length) });
    if (task.status === "OPEN" && task.deadline > now && workflow.shares.some(item => item.wallet === wallet) &&
      !workflow.teamAccepted.includes(wallet)) notices.push({ task: task.id, kind: "team_consent" });
  }
  if (panel?.status === "DISPUTED" && prefs.deadline) {
    const member = panel.members.find(item => item.wallet === wallet);
    if (member && !member.committed && panel.commitUntil > now) notices.push({ task: task.id, kind: "panel_commit" });
    if (member?.committed && !member.revealed && panel.commitUntil <= now && now < panel.revealUntil)
      notices.push({ task: task.id, kind: "panel_reveal" });
  }
  return notices;
}
