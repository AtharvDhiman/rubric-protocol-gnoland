import { realmStatus, getSettings, network, walletFunds } from "@/lib/server/chain";
import { keyAddress, mainnetSignerMatches, mainnetVerifierAddress, signingKey, verifierConfigured } from "@/lib/server/gnokey";
import { isMainnetScope } from "@/lib/server/realm-context";
import { attemptReserve, fundedAttempts, mainnetAttemptLimit, mainnetBudget } from "@/lib/server/mainnet-budget";
import { checkDatabase } from "@/lib/server/storage";
import { operator } from "@/lib/server/verify";
import { runVerdict } from "@/lib/verifier";
import { judgeCutoff } from "@/lib/judge-resilience";
import { requiredFunds } from "@/lib/circuit";
import { fundingError } from "@/lib/server/dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  const net = network();
  const [database, status] = await Promise.all([
    checkDatabase().then(
      () => "connected",
      () => "unavailable",
    ),
    realmStatus(),
  ]);
  const config = status === "active" ? await getSettings().catch(() => null) : null;
  const verifier = isMainnetScope() ? mainnetVerifierAddress() : undefined;
  const [budget, funds] = await Promise.all([
    isMainnetScope() && database === "connected" ? mainnetBudget() : null,
    verifier && config?.verifier === verifier ? walletFunds(verifier).catch(() => null) : null,
  ]);
  const mainnet = isMainnetScope() ? {
    verifier: verifier ?? null,
    keyVerified: !!verifier && await mainnetSignerMatches(verifier),
    verifierMatchesRealm: !!verifier && config?.verifier === verifier,
    attemptLimit: mainnetAttemptLimit(),
    attemptsLeft: budget?.remaining ?? null,
    fundedAttempts: budget && funds ? fundedAttempts(budget.remaining, funds) : null,
    reservePerAttemptUgnot: attemptReserve,
  } : undefined;
  return Response.json(
    {
      network: net.chainId,
      mainnet,
      realm: net.realm,
      database,
      realmStatus: status,
      awaitingApproval: status === "pending",
      callable: Boolean(config),
      fundingError: database !== "connected" ? "Verification storage unavailable." :
        config ? await fundingError(config, mainnet ? {
          signerMatches: mainnet.keyVerified && mainnet.verifierMatchesRealm,
          funded: (mainnet.fundedAttempts ?? 0) > 0, funds,
        } : undefined) : undefined,
      verifierConfigured: verifierConfigured(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const judgeDeadlineMs = judgeCutoff();
  if (!operator(request)) {
    return Response.json({ error: "Operator authorization required." }, { status: 401 });
  }
  await checkDatabase();
  const signer = await signingKey()
    .then(async key => ({ address: key ? await keyAddress(key) : undefined, issue: null as string | null }))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "";
      return {
        address: undefined,
        issue: /^(Bundled gnokey|gnokey:|Could not load the verifier wallet)/.test(message)
          ? message : "Testnet signer initialization failed.",
      };
    });
  const { address } = signer;
  const [funds, config] = await Promise.all([
    address ? walletFunds(address).catch(() => null) : null,
    getSettings().catch(() => null),
  ]);
  // Exercise the live model without signing or sending a chain transaction.
  const result = await runVerdict(
    { title: "Verifier health probe", clauses: ["The delivered report contains exactly the value 42."] },
    { content: "Delivered report value: 42.", workerAddress: address ?? "" },
    { provider: "gemini", judgeDeadlineMs },
  ).catch(() => null);
  return Response.json(
    {
      database: "connected",
      signer: address ?? null,
    signerIssue: signer.issue,
      signerMatchesRealm: Boolean(address && config?.verifier === address),
      funded: Boolean(funds && funds.balance >= requiredFunds(funds, 0) && funds.fee <= 20_000),
      modelResponded: Boolean(result && result.holdKind !== "operational" && result.clauses.length === 1),
      probeApproved: result?.approved ?? false,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
