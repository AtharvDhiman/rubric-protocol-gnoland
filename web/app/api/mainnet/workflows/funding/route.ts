import * as z from "zod";
import { addressPattern, mainnetBountyCap, mainnetGasFee, requiredFunds } from "@/lib/circuit";
import { enablement } from "@/lib/mainnet-deployment.mjs";
import { mainnetFundingPlan } from "@/lib/mainnet-workflow";
import { readBoundedJson } from "@/lib/server/bounded-json";
import {
  chainHead, getMilestones, getQuorumVerifier, getSettings, getTask, isReviewer, network, quorumVersion, realmStatus,
  walletFunds, workflowVersion,
} from "@/lib/server/chain";
import { checkDatabase } from "@/lib/server/storage";
import { mainnetRoute } from "@/lib/server/realm-context";
import { mutationError, throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const intent = z.strictObject({
  caller: z.string().regex(addressPattern), reviewer: z.string().regex(addressPattern),
  method: z.enum(["SealWorkflow", "SealProject", "SealWithQuorum"]),
  args: z.array(z.string().max(800)).min(4).max(9), amount: z.number().int().min(1).max(mainnetBountyCap),
});

// This is a read-only preflight. Only Adena on the connected device signs.
export const POST = mainnetRoute(async request => {
  const denied = mutationError(request);
  if (denied) return reply({ error: "Use a same-site JSON request." }, denied);
  if (throttle(request, "mainnet-workflow-check", 12)) return reply({ error: "Workflow checks are rate limited." }, 429);
  const body = await readBoundedJson(request, 4096);
  if (!body.ok) return reply({ error: "Invalid workflow request." }, body.status);
  const parsed = intent.safeParse(body.value);
  if (!parsed.success) return reply({ error: "Invalid workflow terms." }, 400);
  const call = parsed.data;
  try {
    const [config, head, version, status] = await Promise.all([getSettings(), chainHead(), workflowVersion(), realmStatus()]);
    const now = head.time;
    if (status !== "active" || head.height < enablement.height || head.rpc !== network().rpc || Math.abs(Date.now() / 1000 - now) > 120)
      return reply({ error: "Could not confirm a current mainnet block and live contract." }, 503);
    const plan = mainnetFundingPlan(call, config, now);
    if (!version || !plan) return reply({ error: "Check mainnet terms, payout recipients and independent reviewer." }, 409);
    const [reviewer, project, tasks, members, capability, quote] = await Promise.all([
      isReviewer(call.reviewer), plan.project ? getMilestones(plan.project) : null,
      Promise.all(plan.taskIds.map(getTask)), Promise.all(plan.members.map(getQuorumVerifier)),
      plan.members.length ? quorumVersion() : null, walletFunds(call.caller), checkDatabase(),
    ]);
    if (!reviewer) return reply({ error: "This independent reviewer is not authorized on mainnet. Funding stopped." }, 409);
    if (tasks.some(Boolean) || project) return reply({ error: "That project or bounty is already funded." }, 409);
    if (members.length && (!capability || members.some(profile => !profile?.active)))
      return reply({ error: "Every quorum member must be registered and active on mainnet." }, 409);
    const funds = { balance: quote.balance, fee: mainnetGasFee };
    if (quote.fee > mainnetGasFee || quote.balance < requiredFunds(funds, call.amount, network().chainId))
      return reply({ error: "Check your mainnet balance, gas price and storage reserve." }, 409);
    return reply({ network: network(), now, config, call, reviewer, funds });
  } catch {
    return reply({ error: "Could not verify mainnet roles and workflow terms. No funds were sent." }, 503);
  }
});
