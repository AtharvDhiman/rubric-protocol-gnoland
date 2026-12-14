import { publicIssue } from "@/lib/server/github-evidence";
import { throttle } from "@/lib/server/request-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (throttle(request, "github-issue", 15)) return reply({ error: "Issue imports are rate limited." }, 429);
  const url = new URL(request.url).searchParams.get("url") ?? "";
  if (!url || url.length > 250) return reply({ error: "Enter a canonical public GitHub issue URL." }, 400);
  try {
    const issue = await publicIssue(url);
    return issue ? reply({ issue }) : reply({ error: "Enter a public issue URL, with no query parameters." }, 400);
  } catch { return reply({ error: "GitHub could not confirm this public issue." }, 503); }
}
