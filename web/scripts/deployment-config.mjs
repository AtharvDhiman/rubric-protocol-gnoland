/** Fail production builds early without logging configuration values. */
export function validateHostedEnvironment(env) {
  const mainnet = env.RUBRIC_CHAIN_ID === "gnoland-1";
  if (!mainnet && env.RUBRIC_CHAIN_ID !== "onyx-1") throw new Error("Set an explicit public RUBRIC_CHAIN_ID.");
  const allowed = mainnet ? ["https://rpc.gno.land"] : ["https://rpc.onyx.testnets.gno.land", "https://gno.rpc.testnet.cumulo.me"];
  if (!allowed.includes(env.RUBRIC_RPC?.replace(/\/$/, ""))) throw new Error("Check RUBRIC_RPC against the selected chain.");
  const explorer = mainnet ? "https://gno.land" : "https://onyx.testnets.gno.land";
  if (env.RUBRIC_EXPLORER && env.RUBRIC_EXPLORER.replace(/\/$/, "") !== explorer)
    throw new Error("Use the matching public RUBRIC_EXPLORER.");
  if (!/^gno\.land\/r\/[a-z0-9][a-z0-9_]*(?:\/[a-z][a-z0-9_]*)+$/.test(env.RUBRIC_REALM ?? ""))
    throw new Error("Configure RUBRIC_REALM with the exact deployed path.");
  const release = env.NEXT_PUBLIC_RUBRIC_ONYX_RELEASE ?? "v24";
  if (!["paused", "v24", "v25"].includes(release))
    throw new Error("Use paused, v24 or v25 for NEXT_PUBLIC_RUBRIC_ONYX_RELEASE.");
  if (release !== "v24" && (mainnet ||
      env.RUBRIC_REALM !== "gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit"))
    throw new Error("Keep the original Onyx realm as the primary scope for this release.");
  if (release === "v25" && env.RUBRIC_MONITOR_V25 !== "both")
    throw new Error("Enable V25 receipt indexing and verification retries with RUBRIC_MONITOR_V25=both.");
  const origin = URL.parse(env.RUBRIC_ORIGIN ?? "");
  if (!origin || origin.protocol !== "https:" || origin.origin !== env.RUBRIC_ORIGIN)
    throw new Error("Set RUBRIC_ORIGIN to the canonical HTTPS origin without a trailing slash.");
  const database = URL.parse(env.DATABASE_URL || env.POSTGRES_URL || "");
  if (!database || !["postgresql:", "postgres:"].includes(database.protocol) || !database.hostname)
    throw new Error("Connect a durable Postgres database.");
  if (Object.keys(env).some(name => /^NEXT_PUBLIC_.*(?:SECRET|PASSWORD|PRIVATE_KEY|MNEMONIC|TOKEN|DATABASE_URL|API_KEY)/i.test(name) && env[name]))
    throw new Error("Check public environment variables for secrets.");
  if (env.RUBRIC_GNOKEY_PASSWORD || (mainnet && (env.RUBRIC_VERIFIER_MNEMONIC || env.RUBRIC_VERIFIER_KEY)))
    throw new Error("Remove local or mainnet signing credentials from this deployment.");
  if (env.RUBRIC_VERIFIER_MNEMONIC && (env.RUBRIC_OPERATOR_TOKEN?.length ?? 0) < 24)
    throw new Error("Configure a private operator token for Onyx verification.");
}
