import { validateHostedEnvironment } from "./deployment-config.mjs";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

if (process.env.VERCEL === "1") {
  if (process.env.VERCEL_ENV === "production") validateHostedEnvironment(process.env);
  if (process.env.RUBRIC_CHAIN_ID === "gnoland-1" && process.env.RUBRIC_MAINNET_AUTOPAY !== "enabled") process.exit(0);
  if (process.platform !== "linux" || process.arch !== "x64") {
    throw new Error("The Rubric verifier requires the Linux x64 Vercel runtime.");
  }
  const url = "https://github.com/gnolang/gno/releases/download/v1.8.1/gnokey_linux_amd64";
  const digest = "196938766ca6123404c415a40537cce455af0715c8b54f15445866ea95e035f6";
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Could not download gnokey (HTTP ${response.status}).`);
  const binary = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(binary).digest("hex") !== digest) throw new Error("gnokey checksum mismatch.");
  await mkdir(".rubric-tools", { recursive: true });
  await writeFile(".rubric-tools/gnokey", binary, { mode: 0o700 });
}
