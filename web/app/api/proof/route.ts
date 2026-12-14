import { idPattern, addressPattern, hashPattern, transactionHash } from "@/lib/circuit";
import { getTask, realmStatus, scope } from "@/lib/server/chain";
import { chainProof, proofReference } from "@/lib/server/proof";
import { throttle } from "@/lib/server/request-policy";
import { reputation, taskPage } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (throttle(request, "proof-read", 90))
    return Response.json({ error: "Too many proof requests." }, { status: 429 });
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const cursor = params.get("cursor");
  const query = (params.get("q") ?? "").trim();
  const title = (params.get("title") ?? "").trim();
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if ((id && !idPattern.test(id)) || (cursor && !idPattern.test(cursor)) || query.length > 68 ||
      title.length > 120 || (title && (id || query)))
    return reply({ error: "Invalid proof reference." }, 400);
  const state = await realmStatus();
  if (state !== "active")
    return reply(
      {
        state,
        error: state === "pending" ? "Package approval is pending." : "Blockchain data is unavailable.",
      },
      503,
    );
  try {
    if (id) {
      if (params.get("verify") === "1") {
        if (throttle(request, "proof-chain-check", 12)) return reply({ error: "Too many chain verification requests." }, 429);
        const reference = await proofReference(id);
        return reference ? reply({ reference }) : reply({ error: "No confirmed bounty was found for this ID." }, 404);
      }
      const proof = await chainProof(id);
      return proof
        ? reply({ proof })
        : reply({ state: "unconfirmed", error: "No confirmed bounty was found for this ID." }, 404);
    }
    if (idPattern.test(query)) {
      const task = await getTask(query);
      return reply({ tasks: task ? [task] : [], nextCursor: null });
    }
    const search = query ? (addressPattern.test(query) ? query : transactionHash(query)) : undefined;
    if (query && (!search || !(hashPattern.test(search) || addressPattern.test(search))))
      return reply({ error: "Use a bounty ID, Gno address, or 32-byte transaction or commitment hash." }, 400);
    const matches = await taskPage(scope(), { search, title: title || undefined, cursor: cursor ?? undefined });
    return reply({
      ...matches,
      activity: search && addressPattern.test(search) ? await reputation(scope(), search) : null,
    });
  } catch {
    return reply({ state: "unavailable", error: "The chain or evidence database could not be read." }, 503);
  }
}
