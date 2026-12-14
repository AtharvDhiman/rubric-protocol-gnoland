import * as z from "zod";
import type { Receipt, Task } from "./circuit";
import { categories } from "./hash";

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
} as const;
export type ActivityKind = keyof typeof activityKinds;
export type Notice = { id: string; task: string; kind: ActivityKind; delivered_at: number; read_at: number | null };
export const noticeId = /^[a-f0-9]{32}:(match|deadline|submission|hold|proposal|dispute|settlement|refund)$/;
export const activityRetention = 90 * 86400_000;

export function taskNotices(tasks: Task[], receipts: Receipt[], wallet: string, prefs: ActivityPreferences, now: number) {
  const notices: { task: string; kind: ActivityKind }[] = [];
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
