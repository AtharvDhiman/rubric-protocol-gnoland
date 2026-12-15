import * as z from "zod";
import { addressPattern, hashPattern, panelCommitSecondsSchema, participationModes, taskSchema, teamShare } from "./circuit";

const address = z.string().regex(addressPattern);
const hash = z.string().regex(hashPattern);
export const workflowSchema = z.strictObject({
  mode: z.enum(participationModes),
  selected: address.or(z.literal("")),
  reservedUntil: z.number().int().nonnegative(),
  accepted: z.boolean(),
  revisionUntil: z.number().int().nonnegative(),
  reviewUntil: z.number().int().positive(),
  revisionReasons: z.enum(["", "evidence", "requirements", "both"]),
  maxRevisions: z.number().int().min(0).max(3),
  applications: z.array(z.strictObject({
    wallet: address, proposal: hash, status: z.enum(["pending", "rejected", "withdrawn"]),
  })).max(20),
  revisions: z.array(z.strictObject({
    before: hash, after: hash.or(z.literal("")), reason: z.enum(["evidence", "requirements"]),
    detail: hash, reviewer: address,
  })).max(3),
  shares: z.array(teamShare).max(5),
  teamAccepted: z.array(address).max(5).default([]),
});
export type Workflow = z.infer<typeof workflowSchema>;

export const projectSchema = z.strictObject({
  total: z.number().positive().int(), sequential: z.boolean(), milestones: z.array(taskSchema).min(2).max(6),
});
export type MilestoneProject = z.infer<typeof projectSchema>;

export const panelSchema = z.strictObject({
  status: taskSchema.shape.status,
  quorum: z.number().int().min(2).max(5),
  commitUntil: z.number().int().nonnegative(),
  commitSeconds: panelCommitSecondsSchema.optional(),
  revealUntil: z.number().int().positive(),
  members: z.array(z.strictObject({ wallet: address, committed: z.boolean(), revealed: z.boolean() })).min(3).max(5),
});
export type Panel = z.infer<typeof panelSchema>;
