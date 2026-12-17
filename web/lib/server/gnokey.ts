import { createHash, randomBytes } from "node:crypto";
import { chmod, copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { mainnetAutopayEnabled, network } from "./realm-context";
import { dedicatedMainnetAddress } from "../../scripts/deployment-config.mjs";

export type KeyNames = { bin: string; home: string; name: string; wsl: boolean; password?: string };

export function verifierKey(): KeyNames | null {
  if (network().chainId === "gnoland-1") return null;
  const name = process.env.RUBRIC_VERIFIER_KEY;
  const home = process.env.RUBRIC_GNOKEY_HOME;
  if (!name || !home || !process.env.RUBRIC_GNOKEY_PASSWORD) return null;
  return { bin: process.env.RUBRIC_GNOKEY_BIN || "gnokey", home, name, wsl: process.env.RUBRIC_GNOKEY_WSL === "1" };
}

export function runKey(config: KeyNames, args: string[], secretInput?: string) {
  const { bin, wsl } = config;
  const env: NodeJS.ProcessEnv = config.password
    ? { NODE_ENV: process.env.NODE_ENV, GNOHOME: config.home } : { ...process.env };
  delete env.RUBRIC_MAINNET_VERIFIER_MNEMONIC;
  delete env.RUBRIC_VERIFIER_MNEMONIC;
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      wsl ? "wsl.exe" : bin,
      wsl ? ["-e", bin, ...args] : args,
      {
        timeout: 55_000,
        windowsHide: true,
        maxBuffer: 256_000,
        // gnokey resolves its home before processing flags. Give hosted calls
        // a writable home without forwarding the web function's credentials.
        env,
      },
      (error, stdout, stderr) => {
        if (error) {
          const reason = /GLIBC_[0-9.]+.*not found/.test(stderr)
            ? "Linux C library version unavailable"
            : error.code === "EACCES"
              ? "process execution denied"
              : error.code === "ENOENT"
                ? "binary loader unavailable"
                : "command failed";
          const known = [
            "invalid bip39 mnemonic",
            "passwords do not match",
            "operation not permitted",
            "permission denied",
            "read-only file system",
            "failed to create new OS thread",
            "no such file or directory",
            "couldn't get user config dir",
            "fatal error",
            "inappropriate ioctl",
            "failed to listen",
            "end of file",
            "bad system call",
            "no such device",
            "network is unreachable",
          ];
          const diagnostics = (stdout + "\n" + stderr).toLowerCase();
          const detail = known.find((value) => diagnostics.includes(value));
          const code = error.signal || (typeof error.code === "number" ? error.code : "startup");
          reject(new Error(`gnokey: ${args[0]} ${reason} (${code})${detail ? " · " + detail : ""}`));
        } else resolve(stdout);
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(secretInput);
  });
}

export async function keyAddress(config: KeyNames) {
  const output = await runKey(config, ["list", "-home", config.home]);
  const line = output
    .split(/\r?\n/)
    .find((line) => line.split(/\.\s+/, 2)[1]?.startsWith(`${config.name} (local)`));
  return line?.match(/addr: (g1[a-z0-9]+)/)?.[1];
}

let imported: Promise<KeyNames> | undefined;

export function verifierConfigured() {
  if (network().chainId === "gnoland-1") return Boolean(mainnetVerifierAddress());
  return Boolean(verifierKey() || (process.env.VERCEL === "1" && process.env.RUBRIC_VERIFIER_MNEMONIC));
}

export async function signingKey() {
  if (network().chainId === "gnoland-1") return null;
  const local = verifierKey();
  if (local) return local;
  const mnemonic = process.env.RUBRIC_VERIFIER_MNEMONIC?.trim();
  if (process.env.VERCEL !== "1" || !mnemonic || process.env.RUBRIC_CHAIN_ID !== "onyx-1") return null;
  imported ??= importSigner(mnemonic).catch((error) => {
    imported = undefined;
    throw error;
  });
  return imported;
}

export function mainnetVerifierAddress(): string | undefined {
  return mainnetAutopayEnabled() ? dedicatedMainnetAddress(process.env) : undefined;
}

/** Mainnet has no local, legacy or Onyx fallback. Its keyring is per invocation. */
export async function withMainnetSigningKey<T>(address: string, callback: (key: KeyNames) => Promise<T>) {
  if (!address || address !== mainnetVerifierAddress()) throw new Error("Mainnet signer is disabled in this deployment.");
  const key = await importSigner(process.env.RUBRIC_MAINNET_VERIFIER_MNEMONIC!.trim(), address);
  try {
    if (address !== mainnetVerifierAddress()) throw new Error("Mainnet signer configuration changed.");
    return await callback(key);
  } finally {
    await rm(key.home, { recursive: true, force: true }).catch(() => undefined);
  }
}

// Coalesce readiness probes without retaining the imported key. Settlement
// always does its own fresh key import and address check.
let readiness: { fingerprint: string; expires: number; result: Promise<boolean> } | undefined;
export async function mainnetSignerMatches(address: string): Promise<boolean> {
  if (!address || address !== mainnetVerifierAddress()) return false;
  const fingerprint = createHash("sha256").update(address).update(process.env.RUBRIC_MAINNET_VERIFIER_MNEMONIC!).digest("hex");
  if (!readiness || readiness.fingerprint !== fingerprint || Date.now() >= readiness.expires) {
    readiness = { fingerprint, expires: Date.now() + 60_000,
      result: withMainnetSigningKey(address, async () => true).catch(() => false) };
  }
  return readiness.result;
}

async function importSigner(mnemonic: string, mainnetAddress?: string) {
  const home = await mkdtemp(join(tmpdir(), "rubric-signer-"));
  const bin = join(home, "gnokey");
  const name = mainnetAddress ? "rubric-mainnet-verifier" : "rubric-onyx-verifier";
  const password = randomBytes(32).toString("hex");
  const key = { home, bin, name, password, wsl: false };
  try {
    await copyFile(join(/* turbopackIgnore: true */ process.cwd(), ".rubric-tools", "gnokey"), bin).catch(() => {
      throw new Error("Bundled gnokey was not found.");
    });
    await chmod(bin, 0o700);
    await runKey(
      key,
      ["add", "-quiet", "-home", home, "-insecure-password-stdin", "-recover", "-nobackup", name],
      mnemonic + "\n" + password + "\n" + password + "\n",
    );
    const address = await keyAddress(key);
    if (!address || (mainnetAddress && address !== mainnetAddress)) throw new Error("Could not load the verifier wallet.");
    return key;
  } catch (error) {
    await rm(home, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}
