import * as z from "zod";
import { configSchema, statsSchema, taskSchema, type RealmConfig, type Stats, type Task } from "../circuit";
import { chain, enablement, height, realm, uploadHash } from "../mainnet-deployment.mjs";
import { verifyMainnet } from "./mainnet-upload.mjs";
import { mainnetRPC, makeRpc } from "./rpc";

type Receipt = { hash: string; height: number; verified: true };
export type MainnetOverview = {
  chain: "gnoland-1";
  realm: string;
  observedHeight: number;
  activation: "live";
  callable: true;
  paused: boolean;
  config: Required<RealmConfig>;
  stats: Required<Stats>;
  tasks: Task[];
  upload: Receipt;
  enablement: Receipt & { storageDeposit: string; storageBytes: number };
};

const totals = statsSchema.required().refine(stats =>
  Object.values(stats).every(n => Number.isSafeInteger(n) && n >= 0));
const latest = z.array(taskSchema).max(12);

// Never switch the hosted app's Onyx context. All reads are scoped to the
// deployed mainnet realm, without accessing a wallet or the hosted database.
export async function readMainnetOverview(): Promise<MainnetOverview> {
  const rpc = makeRpc(chain, [mainnetRPC]);
  const [report, head] = await Promise.all([verifyMainnet(), rpc.head()]);
  if (report.chain !== chain || report.realm !== realm || report.activation !== "live" ||
      !report.callable || !("enablement" in report) || !report.enablement.verified ||
      report.enablement.hash !== enablement.hash || report.enablement.height !== enablement.height ||
      !report.upload.verified || report.upload.hash !== uploadHash || report.upload.height !== height ||
      !Number.isSafeInteger(report.observedHeight) || report.observedHeight < enablement.height ||
      Math.abs(head.height - report.observedHeight) > 12 || Math.abs(Date.now() / 1000 - head.time) > 120)
    throw new Error("Unconfirmed mainnet deployment or stale head.");

  // Pin the three views to the same height even if a block arrives mid-request.
  async function render<T>(key: "stats" | "list/0" | "config", schema: z.ZodType<T>) {
    const query = new URLSearchParams({
      path: JSON.stringify("vm/qrender"),
      data: "0x" + Buffer.from(realm + ":" + key).toString("hex"),
      height: String(report.observedHeight),
    });
    const result = await rpc.read<{ response?: { ResponseBase?: { Error: unknown; Data: unknown } } }>(
      "abci_query?" + query,
    );
    const base = result.response?.ResponseBase;
    if (base?.Error !== null || typeof base.Data !== "string" || base.Data.length > 65536)
      throw new Error("Invalid mainnet response.");
    const bytes = Buffer.from(base.Data, "base64");
    if (bytes.toString("base64") !== base.Data) throw new Error("Malformed mainnet payload.");
    return schema.parse(JSON.parse(bytes.toString("utf8")));
  }

  const [config, stats, tasks] = await Promise.all([
    render("config", configSchema.required()), render("stats", totals), render("list/0", latest),
  ]);
  if (Object.entries(config).some(([key, value]) => report.config[key] !== value))
    throw new Error("Mainnet settings changed during verification.");
  const count = stats.open + stats.submitted + stats.held + stats.proposed + stats.disputed + stats.settled + stats.refunded;
  if (tasks.length !== Math.min(count, 12) || new Set(tasks.map(t => t.id)).size !== tasks.length)
    throw new Error("Inconsistent mainnet task list.");

  return {
    chain, realm, observedHeight: report.observedHeight, activation: "live", callable: true,
    paused: config.paused, config, stats, tasks,
    upload: { hash: uploadHash, height, verified: true },
    enablement: { hash: enablement.hash, height: enablement.height, verified: true,
      storageBytes: enablement.storageBytes, storageDeposit: enablement.storageDeposit },
  };
}
