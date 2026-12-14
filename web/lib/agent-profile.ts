import * as z from "zod";
import { addressPattern } from "./circuit";
import { categories } from "./hash";

const text = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value));
const tags = z.array(text(32)).min(1).max(8).refine(items => new Set(items.map(item => item.toLowerCase())).size === items.length);
export const agentProfile = z.strictObject({
  name: text(50),
  description: text(300),
  skills: tags,
  capabilities: tags,
  categories: z.array(z.enum(categories)).min(1).max(categories.length).refine(items => new Set(items).size === items.length),
  available: z.boolean(),
});
export const agentListing = agentProfile.extend({
  wallet: z.string().regex(addressPattern),
  updated: z.number().int(),
});
export type AgentProfile = z.infer<typeof agentProfile>;
export type AgentListing = z.infer<typeof agentListing>;
