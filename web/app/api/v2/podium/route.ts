import * as z from "zod";
import { categories } from "@/lib/hash";
import { podiumCompositeScore, REPUTATION_FORMULA_VERSION } from "@/lib/reputation";
import { chainHead, scope } from "@/lib/server/chain";
import { throttle } from "@/lib/server/request-policy";
import { contributorLeaderboard, monitorState } from "@/lib/server/storage";

export const runtime = "nodejs";
const reply = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": status === 200 ? "public, s-maxage=60" : "no-store" },
});

export async function GET(request: Request) {
  if (throttle(request, "podium", 35)) return reply({ error: "Podium queries are rate limited." }, 429);
  const category = z.enum(categories).optional().safeParse(new URL(request.url).searchParams.get("category") || undefined);
  if (!category.success) return reply({ error: "Choose a supported category." }, 400);
  try {
    const key = scope();
    const [rawEntries, status, head] = await Promise.all([contributorLeaderboard(key, category.data), monitorState(key), chainHead()]);
    const entries = rawEntries
      .map((e) => ({
        ...e,
        score: podiumCompositeScore(e.paid, e.counterparties),
      }))
      .sort((a, b) => b.score - a.score || b.counterparties - a.counterparties);
    return reply({
      formulaVersion: REPUTATION_FORMULA_VERSION,
      entries,
      coverage: { indexedBlock: status?.height ?? null, head: head.height },
      minimumUgnot: 100000,
    });
  } catch {
    return reply({ error: "The contributor index is temporarily unavailable." }, 503);
  }
}
