export const onyxRPC = "https://rpc.onyx.testnets.gno.land";
export const onyxFallback = "https://gno.rpc.testnet.cumulo.me";
export const mainnetRPC = "https://rpc.gno.land";

export type ChainHead = { rpc: string; height: number; time: number; latency: number };

export function rpcOrigins(chain: string, preferred: string) {
  const url = new URL(preferred);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("Invalid RPC origin.");
  if (chain === "onyx-1" && [onyxRPC, onyxFallback].includes(url.origin))
    return [...new Set([url.origin, onyxRPC, onyxFallback])];
  if (chain === "gnoland-1" && url.origin === mainnetRPC) return [mainnetRPC];
  if (
    chain === "dev" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
    ["http:", "https:"].includes(url.protocol)
  )
    return [url.origin];
  throw new Error("Configure a trusted RPC for the selected Gno.land network.");
}

export function makeRpc(expectedChain: string, candidates: string[], fetcher = fetch) {
  const heads = new Map<string, { until: number; request: Promise<ChainHead> }>();
  let preferred = candidates[0];
  let latest: ChainHead | undefined;

  async function fetchResult<T>(origin: string, path: string) {
    const response = await fetcher(origin + "/" + path, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw new Error("RPC did not answer.");
    const data = await response.json();
    if (!data.result || data.error) throw new Error("RPC did not return a result.");
    return data.result as T;
  }

  function head(origin: string) {
    const cached = heads.get(origin);
    if (cached && Date.now() < cached.until) return cached.request;
    const start = Date.now();
    const request = fetchResult<{
      node_info?: { network: string };
      sync_info?: { catching_up: boolean; latest_block_height: string; latest_block_time: string };
    }>(origin, "status")
      .then((status) => {
        const height = Number(status.sync_info?.latest_block_height);
        const time = Date.parse(status.sync_info?.latest_block_time ?? "") / 1000;
        if (
          status.node_info?.network !== expectedChain ||
          status.sync_info?.catching_up !== false ||
          !Number.isSafeInteger(height) ||
          height < 1 ||
          !Number.isFinite(time)
        )
          throw new Error("RPC could not verify the expected chain.");
        return { rpc: origin, height, time, latency: Date.now() - start };
      })
      .catch((error) => {
        heads.delete(origin);
        throw error;
      });
    heads.set(origin, { until: start + 3500, request });
    return request;
  }

  async function perform<T>(operation: (head: ChainHead) => Promise<T>): Promise<T> {
    for (const origin of new Set([preferred, ...candidates])) {
      try {
        const chainHead = await head(origin);
        if (latest && chainHead.height + 12 < latest.height)
          throw new Error("RPC is behind the last confirmed chain head.");
        const result = await operation(chainHead);
        latest = chainHead;
        preferred = origin;
        return result;
      } catch {
        heads.delete(origin);
      }
    }
    throw new Error("All trusted Gno RPC endpoints are unavailable.");
  }

  return {
    head: () => perform(async (value) => value),
    read: <T>(path: string) => perform<T>(({ rpc }) => fetchResult<T>(rpc, path)),
  };
}
