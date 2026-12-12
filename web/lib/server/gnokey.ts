import { execFile } from "node:child_process";

export type KeyNames = { bin: string; home: string; name: string; wsl: boolean };

export function verifierKey(): KeyNames | null {
  const name = process.env.RUBRIC_VERIFIER_KEY;
  const home = process.env.RUBRIC_GNOKEY_HOME;
  if (!name || !home || !process.env.RUBRIC_GNOKEY_PASSWORD) return null;
  return { bin: process.env.RUBRIC_GNOKEY_BIN || "gnokey", home, name, wsl: process.env.RUBRIC_GNOKEY_WSL === "1" };
}

export function runKey(config: KeyNames, args: string[], secretInput?: string) {
  const { bin, wsl } = config;
  return new Promise<string>((resolve, reject) => {
    const child = execFile(wsl ? "wsl.exe" : bin, wsl ? ["-e", bin, ...args] : args,
      { timeout: 55_000, windowsHide: true, maxBuffer: 256_000 }, (error, stdout) => {
        if (error) reject(new Error("gnokey failed to complete the request."));
        else resolve(stdout);
      });
    child.stdin?.on("error", () => {});
    child.stdin?.end(secretInput);
  });
}

export async function keyAddress(config: KeyNames) {
  const output = await runKey(config, ["list", "-home", config.home]);
  const line = output.split(/\r?\n/).find(line => line.split(/\.\s+/, 2)[1]?.startsWith(`${config.name} (local)`));
  return line?.match(/addr: (g1[a-z0-9]+)/)?.[1];
}
