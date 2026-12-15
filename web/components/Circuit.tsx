"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Activity, ArrowRight, ArrowUpRight, Flag, LockKeyhole, Plus, Radio, RefreshCw, Wallet } from "lucide-react";
import { templates } from "@/lib/templates";
import { bountyQuote, evidenceRoute, walletQuote } from "@/lib/bounty-preflight";
import { FundingPreview, ImageCheck, TaskGuidance, WalletCheck } from "./BountyPreflight";
import preflight from "./BountyPreflight.module.css";
import { assertRouteNetwork as assertNetwork } from "@/lib/realm-paths";
import { onyxV24Realm } from "@/lib/onyx-v24";
import { workbenchDraftKey } from "@/lib/workbench";
import { checkFunds, connectWallet, currentAccount, callRealm, signNote, UnknownTransactionError } from "@/lib/adena";
import { Telemetry, type Report } from "./Telemetry";
import { DashboardHeader } from "./DashboardHeader";
import type { VerifierQuorum } from "@/lib/quorum";
import type { Panel, Workflow } from "@/lib/workflow";
import {
  noteText,
  disputeText,
  disputePurpose,
  maxDeposit,
  type Funds,
  type Receipt,
  type HoldNote,
  gnot,
  idPattern,
  maxSubmission,
  parseRubric,
  parseSubmission,
  toUgnot,
  type CircuitNetwork,
  type RealmConfig,
  type Stats,
  type TaskView,
} from "@/lib/circuit";
import {
  canonicalizeRubric,
  categories,
  type Rubric,
  hashRubricHex,
  hashSubmissionHex,
  hashVerdictHex,
  validateRubric,
} from "@/lib/hash";
import {
  buildReviewedVerdict,
  challengeHash,
  decisionApproves,
  validateReviewHoldReason,
  reviewHoldHash,
  validateDecision,
} from "@/lib/review";

type State = Partial<Report> & {
  activity: Record<string, { time: number; label: string; hash?: string }[]>;
  total: number;
  more: boolean;
  funds: Funds | null;
  receipts: Receipt[];
  notes: HoldNote[];
  disputes?: HoldNote[];
  serverTime: number;
  network: CircuitNetwork;
  ready: boolean;
  realmStatus?: "active" | "pending" | "rejected" | "unavailable" | "misconfigured";
  nextCursor?: string | null;
  onChainTotal?: number;
  awaitingApproval?: boolean;
  tasks: TaskView[];
  task: TaskView | null;
  stats: Stats | null;
  config: RealmConfig | null;
  reviewer: boolean;
  quorum?: VerifierQuorum;
};
type Evidence = { tx?: string; action: string; id: string; address?: string; value: unknown };
const statusLabels = {
  OPEN: "Open",
  SUBMITTED: "Verifying",
  HELD: "In review",
  PROPOSED: "Challenge window",
  DISPUTED: "Disputed",
  SETTLED: "Paid",
  REFUNDED: "Refunded",
};
const viewDescriptions: Record<string, string> = {
  grid: "Find funded work with sealed acceptance criteria.",
  mine: "Follow your bounties, submissions and review activity.",
  stats: "Follow protocol activity and confirmed payouts.",
  monitor: "Check the verification queue and receipt index.",
  review: "Inspect held submissions awaiting an independent decision.",
  create: "Set the acceptance criteria and fund the bounty.",
  detail: "Read the criteria, submitted work and settlement evidence.",
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const short = (s: string) => (s ? s.slice(0, 9) + "…" + s.slice(-5) : "—");
const blankDraft = { title: "", clauses: "", category: "Content", amount: "", deadline: "", challenge: false };

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000), ...init });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "The request failed. Please try again.");
  if (data === null) throw new Error("The server returned an unreadable response. Please try again.");
  return data;
}

export function Circuit({ v24 = false }: { v24?: boolean }) {
  const prefix = v24 ? "/v24" : "";
  const circuitPath = v24 ? "/v24/circuit" : "/circuit";
  const proofPath = v24 ? "/v24/proof" : "/proof";
  const endpoint = v24 ? "/api/v24/circuit" : "/api/circuit";
  const workflowsEndpoint = v24 ? "/api/v24/workflows" : "/api/v2/workflows";
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get("id");
  const view = id ? "detail" : (params.get("view") ?? "grid");
  const page = Math.max(0, Number(params.get("page")) || 0);
  const [read, setRead] = useState<{ key: string; data?: State; error?: string }>();
  const [address, setAddress] = useState("");
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  // Connecting Adena changes the viewer query, temporarily unmounting the forms.
  // Keep unsent details in memory only, scoped to this circuit and task.
  const [draft, setDraft] = useState(blankDraft);
  const [work, setWork] = useState<{id: string; text: string; owner: string} | null>(null);
  const inProgress = useRef(false);
  const [recovery, setRecovery] = useState<Evidence | null>(null);
  const filters = params.toString();
  const query = new URLSearchParams(filters);
  query.delete("funds");
  query.delete("viewer");
  if (address) query.set("viewer", address);
  const readKey = `${endpoint}?${query}`;
  const state = read?.key === readKey ? read.data : undefined;
  const loadError = read?.key === readKey ? read.error : undefined;
  const readLatest = useRef<() => Promise<void>>(async () => {});
  const dialog = useRef<HTMLDialogElement>(null);
  const decision = useRef<(yes: boolean) => void>(() => {});
  const [preview, setPreview] = useState<{
    funds: Funds;
    signer: string;
    amount: number;
    method: string;
    args: string[];
    rubric?: Rubric;
  } | null>(null);
  function link(key: string, value: string) {
    const next = new URLSearchParams(filters);
    if (key !== "page") next.delete("page");
    if (key !== "cursor") next.delete("cursor");
    if (key === "cursor") next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    return circuitPath + "?" + next;
  }

  const refresh = useCallback(() => readLatest.current(), []);

  useEffect(() => {
    let timer: number;
    let current: AbortController | undefined;
    const load = async () => {
      window.clearTimeout(timer);
      current?.abort();
      const controller = new AbortController();
      current = controller;
      const timeout = AbortSignal.timeout(16_000);
      try {
        const data = await request<State>(readKey, {
          signal: AbortSignal.any([controller.signal, timeout]),
        });
        assertNetwork(data.network, v24);
        if (!controller.signal.aborted) setRead({ key: readKey, data });
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = timeout.aborted
          ? "Race Control took too long to respond. Please try again."
          : (error as Error).message;
        setRead((previous) => ({
          key: readKey,
          data: !v24 && previous?.key === readKey ? previous.data : undefined,
          error: message,
        }));
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(load, 12_000);
      }
    };
    readLatest.current = load;
    void load();
    return () => {
      current?.abort();
      window.clearTimeout(timer);
      readLatest.current = async () => {};
    };
  }, [readKey, v24]);

  const net = state?.network;
  const walletChain = read?.data?.network.chainId;
  const session = "rubric:wallet:" + walletChain + (v24 ? ":" + onyxV24Realm : "");
  const readOnly = walletChain === "gnoland-1";
  useEffect(() => {
    if (!walletChain) return;
    const chainId = walletChain;
    let active = true;
    async function restore() {
      try {
        if (!sessionStorage.getItem(session)) return;
        const account = await currentAccount(chainId);
        if (active && sessionStorage.getItem(session)) setAddress(account);
      } catch (error) {
        if (active) {
          setAddress("");
          setProblem(error instanceof Error ? error.message : "Reconnect Adena to continue.");
        }
      }
    }
    const timer = window.setTimeout(() => void restore(), 0);
    window.addEventListener("focus", restore);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("focus", restore);
    };
  }, [walletChain, session]);
  const task = state?.task?.id === id ? state.task : null;
  const submission = work && work.id === id && (!work.owner || work.owner === address) ? work.text : "";
  const visual = task?.rubric && evidenceRoute(task.rubric.clauses) === "visual";
  const quote = bountyQuote(draft.amount, state?.config?.maxBounty ?? 0, state?.config?.feeBps ?? 0);
  const signingShortfall = walletQuote(state?.funds ?? null, 0)?.shortfall;
  const recoveryKey = v24 ? `rubric:pending:onyx-1:${onyxV24Realm}` :
    net ? `rubric:pending:${net.chainId}:${net.realm}` : "";
  useEffect(() => {
    if (!recoveryKey) return;
    const timer = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(recoveryKey);
        setRecovery(raw ? JSON.parse(raw) as Evidence : null);
      } catch { /* Recovery remains available in memory. */ }
    });
    return () => window.clearTimeout(timer);
  },[recoveryKey]);

  async function action(work: () => Promise<void>) {
    if (inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    setProblem("");
    setNotice("");
    try {
      await work();
    } catch (error) {
      setNotice("");
      setProblem((error as Error).message);
    } finally {
      inProgress.current = false;
      setBusy(false);
      await refresh();
    }
  }

  function connect() {
    void action(async () => {
      if (address) {
        setAddress("");
        setWork(null);
        try { sessionStorage.removeItem(session); } catch { /* Optional session storage. */ }
        return;
      }
      if (net) {
        assertNetwork(net, v24);
        setAddress(await connectWallet(net));
        try { sessionStorage.setItem(session, "1"); } catch { /* Optional session storage. */ }
      }
    });
  }

  function remember(evidence: Evidence | null) {
    setRecovery(evidence);
    try {
      if (evidence) window.sessionStorage.setItem(recoveryKey, JSON.stringify(evidence));
      else window.sessionStorage.removeItem(recoveryKey);
    } catch { /* Recovery remains available in this tab. */ }
  }

  async function publish(evidence: Evidence) {
    return request<{ task: TaskView }>(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(evidence),
    });
  }

  async function complete(evidence: Evidence) {
    let cause = "The chain has not confirmed the commitment yet.";
    for (let i = 0; i < 8; i++) {
      try {
        await publish(evidence);
        remember(null);
        setNotice("Evidence published. Its hash matches the on-chain commitment." + (evidence.tx ? " Transaction " + evidence.tx : ""));
        return;
      } catch (error) {
        cause = (error as Error).message;
        await wait(Math.min(4000, 900 + i * 350));
      }
    }
    throw new Error(cause + " Retry publishing once the transaction confirms.");
  }

  async function transact(
    method: string,
    args: string[],
    amount: number,
    evidence?: Evidence,
    confirmed?: (t: TaskView) => boolean,
  ) {
    if (!net || !address) throw new Error("Connect an Adena wallet first.");
    assertNetwork(net, v24);
    if (recovery) throw new Error("Finish publishing the pending transaction evidence first.");
    if (task && (task.participation || task.panelSize) &&
      ["SubmitWork", "CancelBounty", "RecordVerdict"].includes(method)) {
      const check = await request<{
        workflow?: Workflow | null; panel?: Panel | null; now: number; network: CircuitNetwork;
      }>(`${workflowsEndpoint}?id=${task.id}`);
      const { workflow, panel, now } = check;
      if ((task.participation && !workflow) || (task.panelSize && !panel) || !Number.isSafeInteger(now) ||
        check.network.chainId !== net.chainId || check.network.realm !== net.realm)
        throw new Error("The workflow could not be verified. Refresh the bounty before signing.");
      const reserved = workflow && workflow.accepted && now < workflow.reservedUntil;
      const teamReady = workflow && workflow.shares.length > 0 &&
        workflow.shares.every(share => workflow.teamAccepted.includes(share.wallet));
      if (method === "SubmitWork") {
        if (panel?.members.some(member => member.wallet === address))
          throw new Error("Members of the sealed review panel cannot submit work.");
        if (workflow?.mode === "team" && (!teamReady || workflow.shares[0]?.wallet !== address))
          throw new Error("All team members must accept their shares before the lead submits the work.");
        if (workflow && ["selection", "invitation"].includes(workflow.mode) &&
          (!reserved || workflow.selected !== address))
          throw new Error(v24 ? "Accept an active assignment on the V24 realm before submitting." :
            "Accept an active assignment in Workflow Garage before submitting.");
      }
      if (method === "CancelBounty" && (reserved || teamReady))
        throw new Error("This bounty has an active assignment or accepted team shares and cannot be cancelled.");
      if (method === "RecordVerdict" && workflow?.revisions.at(-1)?.after === "" &&
        (now < workflow.revisionUntil || args[3] === "true"))
        throw new Error("A revision is pending. After its deadline only a rejection is allowed without resubmission.");
    }
    const funds = await checkFunds(net, address, amount);
    setPreview({
      funds,
      signer: address,
      amount,
      method,
      args,
      rubric: evidence?.action === "rubric" ? (evidence.value as Rubric) : undefined,
    });
    const accepted = await new Promise<boolean>((resolve) => {
      decision.current = resolve;
      dialog.current!.showModal();
    });
    setPreview(null);
    if (!accepted) throw new Error("Signature cancelled.");
    setNotice("Confirm the transaction in Adena.");
    if (evidence) remember(evidence);
    const tx = await callRealm(net, address, method, args, amount, funds.fee).catch((error) => {
      if (evidence && !(error instanceof UnknownTransactionError)) remember(null);
      throw error;
    });
    setNotice(`Waiting for Gno.land confirmation of ${tx}…`);
    if (evidence) {
      const sent = { ...evidence, tx };
      remember(sent);
      await complete(sent);
      return;
    }
    if (confirmed && id) {
      for (let i = 0; i < 8; i++) {
        try {
          const result = await request<State>(`${endpoint}?id=${id}`);
          assertNetwork(result.network, v24);
          if (result.task && confirmed(result.task)) {
            await publish({ action: "receipt", id, value: null, tx });
            setNotice(`Transaction ${tx} confirmed on Gno.land.`);
            return;
          }
        } catch {
          /* The next poll rechecks the on-chain state. */
        }
        await wait(1300);
      }
      throw new Error(`Confirmation of ${tx} is still pending. Check Adena before trying again.`);
    }
  }

  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void action(async () => {
      const rubric = parseRubric({
        category: data.get("category"),
        title: data.get("title"),
        clauses: String(data.get("clauses"))
          .split(/\r?\n/)
          .filter((s) => s.trim()),
      });
      const amount = toUgnot(String(data.get("amount")));
      const deadline = Math.floor(new Date(String(data.get("deadline"))).getTime() / 1000);
      const now = state?.serverTime ?? Math.floor(Date.now() / 1000);
      if (!rubric) throw new Error(validateRubric({ title: draft.title, clauses: draft.clauses.split(/\r?\n/) })[0] ??
        "Enter a title and up to eight criteria, one per line.");
      if (!amount || amount > (state?.config?.maxBounty ?? 0))
        throw new Error("Enter a GNOT bounty within the configured cap.");
      if (!Number.isFinite(deadline) || deadline <= now || deadline > now + 30 * 86400)
        throw new Error("Choose a deadline within the next 30 days.");
      const newId = crypto.randomUUID().replaceAll("-", "");
      const method = data.get("challenge") === "on" ? "SealWithChallenge" : "Seal";
      await transact(method, [newId, hashRubricHex(rubric), String(deadline), String(amount)], amount, {
        action: "rubric",
        id: newId,
        value: rubric,
      });
      setDraft(blankDraft);
      router.push(`${circuitPath}?id=${newId}`);
    });
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!task) return;
    const body = parseSubmission(new FormData(event.currentTarget).get("submission"));
    void action(async () => {
      if (!body) throw new Error("Enter your work as text.");
      await transact("SubmitWork", [task.id, hashSubmissionHex(body)], 0, {
        action: "submission",
        id: task.id,
        value: body,
      });
      setWork(null);
    });
  }

  function human(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!task) return;
    const data = new FormData(event.currentTarget);
    void action(async () => {
      if (task.status === "SUBMITTED") {
        const reason = String(data.get("hold") ?? "").trim();
        if (!reason || reason.length > 600) throw new Error("Give a reason for the hold.");
        await transact("RecordHold", [task.id, task.submissionHash, reviewHoldHash(reason)], 0, {
          action: "hold",
          id: task.id,
          address,
          value: reason,
        });
        return;
      }
      if (!task.rubric || !task.submission)
        throw new Error("The rubric and submission evidence must both be published first.");
      const rubric = task.rubric;
      const result = validateDecision(
        {
          clauses: rubric.clauses.map((_, index) => ({
            index,
            passed: data.get(`pass${index}`) === "yes",
            reason: data.get(`reason${index}`),
          })),
          summary: data.get("summary"),
        },
        rubric.clauses.length,
      );
      if (!result.ok) throw new Error(result.error);
      const approved = decisionApproves(result.value);
      const verdict = buildReviewedVerdict({
        decision: result.value,
        outcome: approved ? "approved" : "rejected",
        reviewerAddress: address,
        rubricTitle: rubric.title,
        clauseCount: rubric.clauses.length,
      });
      await transact(
        "RecordVerdict",
        [task.id, task.submissionHash, hashVerdictHex(verdict), String(approved), "100"],
        0,
        { action: "review", id: task.id, address, value: result.value },
      );
    });
  }

  const titles: Record<string, string> = {
    grid: "STARTING GRID",
    create: "SEAL A BOUNTY",
    detail: "TASK RECORD",
    stats: "TELEMETRY",
    monitor: "PIT WALL",
    review: "REVIEW QUEUE",
    mine: "MY WORK",
  };
  const tasks = state?.tasks ?? [];
  const receipt = state?.receipts?.find((r) => r.task === id && r.hash === params.get("tx"));
  const holdReceipt = state?.receipts?.find((r) => r.task === id && r.method === "RecordHold");
  const isSealedVerifier = Boolean(state?.quorum?.members.includes(address));
  const now = state?.serverTime ?? 0;
  const reclaimable =
    !readOnly &&
    task &&
    task.poster === address &&
    state?.config &&
    ((task.status === "OPEN" && now >= task.deadline) ||
      (["SUBMITTED", "HELD", "DISPUTED"].includes(task.status) && now >= task.deadline + state.config.grace));
  const reviewable =
    !readOnly &&
    task &&
    state?.reviewer &&
    address !== task.poster &&
    address !== task.worker &&
    !isSealedVerifier &&
    !task.teamShares?.some(share => share.wallet === address) &&
    address !== state.config?.feeRecipient && address !== state.config?.verifier && address !== task.proposedSigner &&
    (task.status === "SUBMITTED" && !task.quorumThreshold && !task.challenge ||
      task.status === "HELD" || task.status === "DISPUTED" && !task.panelSize) &&
    now < task.deadline + (state.config?.grace ?? 0);

  return (
    <div className="wrap dashboard circuit-dashboard">
      <dialog className="panel signing" aria-label="Review transaction" ref={dialog} onClose={() => decision.current(false)}>
        {preview && (
          <div className="detail">
            <div className="eyebrow">
              {net?.chainId}{v24 && " · V24"} / {preview.method}
            </div>
            <h2>Review transaction</h2>
            <p>Signing wallet <code>{preview.signer}</code></p>
            <code>{net?.realm}</code>
            {preview.method === "RecordVerdict" && (
              <p className={preflight.hint}>{preview.args[3] === "true"
                ? "Approval releases the worker payout and protocol fee."
                : "Rejection refunds the full bounty to the creator."}</p>
            )}
            {preview.rubric && (
              <>
                <h3>Sealed criteria</h3>
                <code>{canonicalizeRubric(preview.rubric)}</code>
              </>
            )}
            <Digest label="Call arguments" value={preview.args.join(" · ")} />
            <p>
              Send {gnot(preview.amount)} GNOT · Gas reserve {gnot(preview.funds.fee)} GNOT · Storage cap{" "}
              {gnot(maxDeposit)} GNOT
            </p>
            <p>Balance {gnot(preview.funds.balance)} GNOT. Check the final fee in Adena before signing.</p>
            <div className="actions">
              <button className="button outline" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <button
                className="button primary"
                disabled={preview.signer !== address || (v24 && (!state?.ready || net?.chainId !== "onyx-1" || net.realm !== onyxV24Realm))}
                onClick={() => {
                  decision.current(true);
                  dialog.current?.close();
                }}
              >
                Continue to Adena
              </button>
            </div>
          </div>
        )}
      </dialog>
      <DashboardHeader
        label={<><Radio size={17} aria-hidden="true" /> Race control {v24 ? "· Onyx V24" : net && <>· {net.chainId.toUpperCase()}</>}</>}
        title={titles[view] ?? titles.grid}
        description={viewDescriptions[view] ?? viewDescriptions.grid}
      >
        <button
          className="button outline"
          disabled={busy || !net}
          onClick={connect}
        >
          <Wallet size={17} />
          {address ? short(address) + " · Disconnect" : "Connect Adena"}
        </button>
      </DashboardHeader>
      {v24 && (
        <p className="message">
          <strong>Onyx V24 testnet</strong> · Use test GNOT only. Bounties and proofs here are separate from the{" "}
          <Link href="/circuit">original V1 circuit</Link>.
        </p>
      )}
      <nav className="dashboard-nav" aria-label="Circuit tools">
        <Link aria-current={view === "grid" ? "page" : undefined} href={circuitPath}>
          <Flag size={16} /> Bounties
        </Link>
        <Link aria-current={view === "mine" ? "page" : undefined} href={circuitPath + "?view=mine"}>
          <Wallet size={16} /> My work
        </Link>
        <Link aria-current={view === "stats" ? "page" : undefined} href={circuitPath + "?view=stats"}>
          <Activity size={16} /> Telemetry
        </Link>
        <Link aria-current={view === "monitor" ? "page" : undefined} href={circuitPath + "?view=monitor"}>
          Monitor
        </Link>
        <Link href={proofPath}>{v24 && "V24 "}Proof Explorer</Link>
        {!v24 && net?.chainId === "onyx-1" && net.realm + "/v24" === onyxV24Realm && (
          <Link href="/v24/circuit">Onyx V24</Link>
        )}
        <Link href={prefix + "/verifiers"}>Verifiers</Link>
        <Link href={prefix + "/safety-car"}>Safety Car</Link>
        <Link href={prefix + "/garage"}>Agent Garage</Link>
        <Link href={prefix + "/workflows"}>Workflows</Link>
        {v24 && <Link href="/v24/teams">Teams</Link>}
        <Link aria-current={view === "review" ? "page" : undefined} href={circuitPath + "?view=review"}>Review</Link>
        <Link className="new-bounty-link" aria-current={view === "create" ? "page" : undefined} href={circuitPath + "?view=create"}>
          <Plus size={16} /> New bounty
        </Link>
      </nav>
      <div className="wallet-help">
        <a href="https://adena.app/">Get Adena ↗</a> {walletChain === "onyx-1" && <a href="https://faucet.gno.land/">Get test GNOT ↗</a>}
        {net?.realm && net.explorer && (
          <a href={net.explorer + "/" + net.realm.replace("gno.land/", "")}>View realm ↗</a>
        )}
      </div>
      {readOnly && <p className="message">Mainnet is in read-only mode. Browse bounty records and verify proofs here.</p>}
      {address && state?.ready && (
        <p className="message">
          {state?.funds
            ? `${gnot(state.funds.balance)} GNOT available · ${gnot(state.funds.fee)} GNOT gas reserve · up to ${gnot(maxDeposit)} GNOT for storage`
            : "Wallet balance unavailable. The circuit will retry automatically."}
        </p>
      )}
      {loadError && (
        <p role="alert" className="message fault">
          {loadError}{" "}
          <button onClick={() => void refresh()}>
            <RefreshCw size={14} /> Retry
          </button>
        </p>
      )}
      {problem && (
        <p role="alert" className="message fault">
          {problem}
        </p>
      )}
      {notice && (
        <p role="status" className="message">
          {notice}
        </p>
      )}
      {recovery && (
        <section className="panel form">
          <p>Pending {v24 && "V24 "}evidence for <Link href={`${circuitPath}?id=${recovery.id}`}>{recovery.id}</Link>. Retrying publication will never sign another transaction.</p>
          {recovery.tx && <code>{recovery.tx}</code>}
          <div className="actions">
            <button className="button outline" disabled={busy || (v24 && !state?.ready)} onClick={() => void action(() => complete(recovery))}>
              Retry publishing evidence <RefreshCw size={15} />
            </button>
            <button className="button outline" disabled={busy} onClick={() => {
              if (window.confirm("Have you checked that this transaction failed or that its evidence is already published? This removes your local recovery copy.")) remember(null);
            }}>Clear local copy</button>
          </div>
        </section>
      )}
      {!state && !loadError && (
        <p role="status" className="message">
          Reading Gno.land state…
        </p>
      )}
      {state && !state.ready && (
        <section className="panel realm-notice" aria-labelledby="realm-notice-title">
          <span className="realm-icon"><LockKeyhole size={23} aria-hidden="true" /></span>
          <div role="status">
            <h2 id="realm-notice-title">{state.awaitingApproval ? "Awaiting package approval" : "Realm unavailable"}</h2>
            <p>{state.awaitingApproval
              ? `The realm on ${net?.chainId} is awaiting activation.`
              : state.realmStatus === "rejected" ? "The deployment was rejected or is no longer eligible for approval."
                : state.realmStatus === "unavailable" ? "The configured RPC could not verify the realm."
                : "The escrow realm path or network needs configuration."}</p>
          </div>
          <div className="actions realm-actions">
            {!v24 && <>
              <Link className="button primary" href="/demo">Try the guided demo <ArrowRight size={16} /></Link>
              <Link className="button outline" href="/proof#verify-bundle">Verify a sample proof <ArrowRight size={16} /></Link>
            </>}
            {state.awaitingApproval && (
              <a className="button outline" href={`https://${readOnly ? "gpas.gno.land" : "gpas.onyx.testnets.gno.land"}/?path=${encodeURIComponent(state.network.realm)}`}>
                Check package status <ArrowUpRight size={15} />
              </a>
            )}
          </div>
        </section>
      )}
      {state?.ready && state.config && !readOnly && view === "create" && (
        <form className={preflight.layout} onSubmit={create}>
          <div className="panel form">
          <h2>Fund a new task</h2>
          <div className="actions">
            <Link className="button outline" href={prefix + "/workbench"}>Circuit Builder</Link>
            <button type="button" className="button outline" onClick={() => {
              try {
                const saved = sessionStorage.getItem(workbenchDraftKey + prefix);
                const rubric = saved ? parseRubric(JSON.parse(saved)) : null;
                if (!rubric) { setNotice("No Circuit Builder draft is available in this tab."); return; }
                setDraft({ ...draft, title: rubric.title, clauses: rubric.clauses.join("\n"), category: rubric.category ?? draft.category });
                setNotice("Draft loaded. Review the criteria and choose the funding details before signing.");
              } catch { setNotice("Unable to read the draft in this tab."); }
            }}>Load workbench draft</button>
          </div>
          <label>Start from a template<select defaultValue="" onChange={event=>{
            if (!event.currentTarget.value) return;
            const template = templates[Number(event.currentTarget.value)];
            setDraft({ ...draft, title: draft.title || template.title, clauses: draft.clauses || template.clauses.join("\n") });
          }}>
            <option value="">Blank rubric</option>
            {templates.map((template,index)=><option key={template.name} value={index}>{template.name}</option>)}
          </select></label>
          <label>
            Category
            <select name="category" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>
              {categories.map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>
            Task title
            <input name="title" required maxLength={120} placeholder="e.g. Write a Gno.land quickstart"
              value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label>
            Acceptance criteria{" "}
            <small>Up to eight lines of 280 characters each. Start with “Contains exact text:” for a literal check. Criteria and evidence are public.</small>
            <textarea
              name="clauses"
              value={draft.clauses}
              onChange={e => setDraft({ ...draft, clauses: e.target.value })}
              rows={6}
              required
              maxLength={2300}
              placeholder={"Explain how to fund an Onyx wallet.\nInclude a complete example command."}
            />
          </label>
          <div className="form-row">
            <label>
              Bounty (GNOT)
              <input name="amount" required inputMode="decimal" placeholder={quote.placeholder}
                value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })}
                aria-describedby="bounty-amount-hint" aria-invalid={!!quote.error} />
              <small id="bounty-amount-hint" className={quote.error ? preflight.warning : undefined}>
                {quote.error || `Maximum ${gnot(state.config.maxBounty)} GNOT`}
              </small>
            </label>
            <label>
              Work deadline
              <input name="deadline" type="datetime-local" required value={draft.deadline}
                onChange={e => setDraft({ ...draft, deadline: e.target.value })} />
              <small>Local time · within 30 days</small>
            </label>
          </div>
          {state.config?.challengeWindow && (
            <label className={preflight.challenge}>
              <input type="checkbox" name="challenge" checked={draft.challenge}
                onChange={e => setDraft({ ...draft, challenge: e.target.checked })} /> Allow one challenge to an automated verdict
              <small>Escrow stays locked for {state.config.challengeWindow / 3600} hours after the proposal.</small>
            </label>
          )}
          </div>
          <div className={preflight.aside}>
            <FundingPreview quote={quote} config={state.config} criteria={draft.clauses.split(/\r?\n/)}
              address={address} funds={state.funds} challenge={draft.challenge} />
            {state.config.paused ? <p className={preflight.warning}>New bounties are paused.</p> : !address &&
              <button type="button" className="button outline" disabled={busy} onClick={connect}>
                <Wallet size={16} /> Connect creator wallet
              </button>}
            <button className="button primary" disabled={busy || !address || state.config.paused || !quote.payment ||
              !!walletQuote(state.funds, quote.payment.amount)?.shortfall}>
              <LockKeyhole size={16} /> Seal and fund
            </button>
          </div>
        </form>
      )}
      {state?.ready &&
        (view === "stats" || view === "monitor") &&
        state.stats &&
        state.config &&
        state.health &&
        state.analytics &&
        state.queue && (
          <Telemetry
            circuitPath={circuitPath}
            report={{ health: state.health, analytics: state.analytics, queue: state.queue }}
            stats={state.stats}
            config={state.config}
            monitor={view === "monitor"}
          />
        )}
      {state?.ready && (view === "grid" || view === "mine" || view === "review") && (
        <>
          {view === "grid" && (
            <form key={["q", "minimum", "due", "sort"].map(key => params.get(key)).join("|")} className="panel grid-toolbar" onSubmit={event => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const search = new URLSearchParams(filters);
              for (const name of ["q", "minimum", "due", "sort"]) {
                const value = String(data.get(name) ?? "").trim();
                if (value) search.set(name, value);
                else search.delete(name);
              }
              search.delete("cursor");
              search.delete("page");
              router.replace(circuitPath + "?" + search);
            }}>
              <label>Bounty title or ID<input name="q" maxLength={120} defaultValue={params.get("q") ?? ""} /></label>
              <label>Minimum GNOT<input name="minimum" inputMode="decimal" defaultValue={params.get("minimum") ?? ""} /></label>
              <label>Deadline by (UTC)<input name="due" type="date" defaultValue={params.get("due") ?? ""} /></label>
              <label>Sort<select name="sort" defaultValue={params.get("sort") ?? ""}>
                <option value="">Bounty ID</option><option value="reward">Highest reward</option><option value="deadline">Soonest deadline</option>
              </select></label>
              <button className="button outline">Apply filters</button>
            </form>
          )}
          <div className="grid-toolbar">
            <label>
              Status
              <select
                value={params.get("status") ?? ""}
                onChange={(e) => router.replace(link("status", e.target.value))}
              >
                <option value="">All statuses</option>
                {Object.entries(statusLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Category
              <select
                value={params.get("category") ?? ""}
                onChange={(e) => router.replace(link("category", e.target.value))}
              >
                <option value="">All categories</option>
                {[...categories, "Uncategorized"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            {view === "mine" && (
              <label>
                Activity
                <select
                  value={params.get("role") ?? ""}
                  onChange={(e) => router.replace(link("role", e.target.value))}
                >
                  <option value="">All roles</option>
                  {["Posted", "Worked", "Reviewed"].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            )}
            <span>{state.total} tasks</span>
            <Link
              className="button outline"
              href={params.get("q") ? `${proofPath}?search=${encodeURIComponent(params.get("q")!)}` : proofPath}
            >
              Search proofs
            </Link>
            <button className="button outline" onClick={() => void refresh()}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
          {view === "review" && <p className="message">{state.reviewer
            ? "Independent reviewers can sign findings for held tasks during the review window."
            : address ? "This wallet has no reviewer permission. Switch to an authorized independent reviewer in Adena."
              : "Connect an authorized reviewer wallet to open the independent review queue."}</p>}
          {view === "grid" && state.onChainTotal !== undefined && state.total !== state.onChainTotal &&
            !["category", "status", "q", "minimum", "due"].some(key => params.get(key)) &&
            <p className="message">Showing {state.total} indexed bounties of {state.onChainTotal} confirmed on chain.</p>}
          {view === "mine" && !address ? (
            <p className="panel empty">Connect Adena to find tasks you posted or worked on.</p>
          ) : view === "review" && !state.reviewer ? null : tasks.length ? (
            <div className="task-grid">
              {tasks.map((t) => (
                <Link className="panel task-card" key={t.id} href={`${circuitPath}?id=${t.id}`}>
                  <div className="task-card-meta">
                    <span className="status-chip" data-status={t.status}>{statusLabels[t.status]}</span>
                    <span>{t.rubric?.category ?? "Uncategorized"}</span>
                  </div>
                  <h2>{t.rubric?.title ?? `Task ${t.id.slice(0, 8)}`}</h2>
                  {view === "mine" && (
                    <span>
                      {t.poster === address ? "Posted" : t.worker === address ? "Worked" : "Reviewed"} ·{" "}
                      {t.decidedAt
                        ? "Closed " + new Date(t.decidedAt * 1000).toLocaleString()
                        : "Due " + new Date(t.deadline * 1000).toLocaleString()}
                    </span>
                  )}
                  {view === "mine" &&
                    state.activity[t.id]?.map((a, i) => (
                      <small title={a.hash} key={i}>
                        {a.label} · {new Date(a.time).toLocaleString()}
                      </small>
                    ))}
                  <div className="task-card-footer">
                    <span><strong>{gnot(t.amount)}</strong> <small>GNOT</small></span>
                    <span className="card-arrow"><ArrowUpRight size={18} aria-hidden="true" /></span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="panel empty">
              <Flag size={28} />
              <h2>{view === "review" ? "No matching reviews" : "No bounties in this view"}</h2>
              <p>{view === "review" ? "Held bounties appear here when they need a decision." : "New funded tasks appear here after confirmation."}</p>
            </div>
          )}
          <div className="actions pagination">
            {params.get("cursor") && <Link className="button outline" href={link("cursor","")}>First page</Link>}
            {page > 0 && !params.get("cursor") && (
              <Link className="button outline" href={link("page", String(page - 1))}>
                Previous page
              </Link>
            )}
            {state.more && (
              <Link className="button outline" href={state.nextCursor ? link("cursor", state.nextCursor) : link("page", String(page + 1))}>
                Next page <ArrowRight size={15} />
              </Link>
            )}
          </div>
        </>
      )}
      {state?.ready && view === "detail" && task && idPattern.test(task.id) && (
        <div className="task-detail">
          <section className="panel detail">
            <div className="eyebrow">
              {statusLabels[task.status]} · {task.rubric?.category ?? "Uncategorized"} · {gnot(task.amount)} GNOT
            </div>
            <h2>{task.rubric?.title ?? "Sealed bounty"}</h2>
            <Link className="eyebrow" href={proofPath+"/"+task.id}>Open public proof ↗</Link>
            {!readOnly && state.config && <TaskGuidance task={task} address={address} now={now} config={state.config}
              reviewable={!!reviewable} sealedVerifier={isSealedVerifier} />}
            <div className="facts">
              <span>
                Poster <code>{short(task.poster)}</code>
              </span>
              <span>
                Worker <code>{short(task.worker)}</code>
              </span>
              <span>
                Deadline{" "}
                <time dateTime={new Date(task.deadline * 1000).toISOString()}>
                  {new Date(task.deadline * 1000).toLocaleString()}
                </time>
              </span>
            </div>
            <h3>Sealed clauses</h3>
            {task.rubric ? (
              <ol>
                {task.rubric.clauses.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ol>
            ) : (
              <p>The criteria text is awaiting publication.</p>
            )}
            {task.submissionHash && (
              <>
                <h3>Submission</h3>
                <p className="submission">{task.submission ?? "The submission text is awaiting publication."}</p>
              </>
            )}
            {task.holdHash && (
              <>
                <h3>Signed hold history</h3>
                <p>{task.hold ?? "Referral reason awaiting publication."}</p>
                {holdReceipt ? (
                  <>
                    <code>{holdReceipt.signer}</code>
                    <small>On-chain referral · {new Date(holdReceipt.time).toLocaleString()}</small>
                  </>
                ) : (
                  <small>Awaiting indexed signer receipt</small>
                )}
                {state.notes.map((note) => (
                  <div className="queue-row" key={note.proof}>
                    <p>{note.reason}</p>
                    <code>{note.signer}</code>
                    <small>Signed note · {new Date(note.time).toLocaleString()}</small>
                    <details>
                      <summary>Wallet signature</summary>
                      <code>{note.proof}</code>
                    </details>
                  </div>
                ))}
              </>
            )}
            {task.judgeNote && <p className="message">{task.judgeNote}</p>}
            {task.verdictHash && (
              <>
                <h3>
                  {task.method === "panel" ? "Reviewer panel" : task.method === "quorum" ? "Verifier quorum" :
                    task.method === "human" ? "Human" : task.verdict?.metadata?.method === "deterministic" ? "Rule-based" :
                      task.verdict?.metadata?.method === "hybrid" ? "Hybrid" : task.verdict?.metadata?.method === "model" ? "AI" : "Automated"} verdict ·{" "}
                  {task.status === "SETTLED" ? "Approved" : "Rejected"}
                </h3>
                {task.method === "panel" || task.method === "quorum"
                  ? <Link href={`${proofPath}/${task.id}`}>Inspect the committed votes and evidence</Link>
                  : <p>{task.verdict?.summary ?? "The public verdict text is awaiting publication."}</p>}
                {task.verdict?.clauses && (
                  <ol>
                    {task.verdict.clauses.map((c) => (
                      <li key={c.index}>
                        <strong>{c.passed ? "Pass" : "Fail"}</strong> · {c.reason}
                      </li>
                    ))}
                  </ol>
                )}
                <p>
                  Confidence {task.confidence}% · Signed by <code>{short(task.signer)}</code>
                </p>
              </>
            )}
            {task.method === "expiry" && <p>Escrow returned to the poster after expiry.</p>}
          </section>
          <section className="panel detail proof">
            <Link className="eyebrow" href={proofPath+"/"+task.id}>Open public proof ↗</Link>
            <h3>Proof trail</h3>
            <Digest label="Task ID" value={task.id} />
            <Digest label="Rubric hash" value={task.rubricHash} />
            <Digest label="Submission hash" value={task.submissionHash} />
            <Digest label="Hold hash" value={task.holdHash} />
            {(task.participation || task.panelSize || task.quorumThreshold) && <Link href={`${prefix}/workflows?id=${task.id}`}>Open workflow controls</Link>}
            <Digest label="Verdict hash" value={task.verdictHash} />
            <h3>Transaction receipts</h3>
            {receipt && (
              <div className="message">
                <strong>
                  {receipt.method} · {net?.chainId}
                </strong>
                <Digest label="Transaction" value={receipt.hash} />
                <Digest label="Committed digest" value={receipt.commitment} />
                <Digest
                  label="Signer"
                  value={
                    receipt.signer ||
                    (receipt.method === "SubmitWork"
                      ? task.worker
                      : receipt.method === "RecordVerdict"
                        ? task.signer
                        : task.poster)
                  }
                />
                <a href={`${net?.rpc}/block?height=${receipt.height}`} target="_blank" rel="noreferrer">
                  Block {receipt.height} ↗
                </a>
                <Link href={link("tx", "")} scroll={false}>
                  Close receipt
                </Link>
              </div>
            )}
            {!state.receipts.length && <small>Waiting for the block index.</small>}
            {state.receipts.map((r) => (
              <div key={r.hash}>
                <Link scroll={false} href={link("tx", r.hash)}>
                  Explore {r.method} · Block {r.height}
                </Link>
                <small>{new Date(r.time).toLocaleString()}</small>
                <a href={`${net?.rpc}/tx?hash=0x${r.hash}`} target="_blank" rel="noreferrer">
                  <code>{r.hash}</code> ↗
                </a>
              </div>
            ))}
            {net?.explorer && (
              <a href={`${net.explorer}/${net.realm.replace("gno.land/", "")}:task/${task.id}`}>
                Inspect on Gno.land ↗
              </a>
            )}
          </section>
          {!readOnly && task.status === "OPEN" && now < task.deadline && address !== task.poster && !isSealedVerifier && (
            <form className="panel form" onSubmit={submit} key={task.id}>
              <h2>Submit work</h2>
              {task.participation && task.participation !== "open" && <p>
                {task.participation === "team" ? "Confirm the payout shares with your team" : "Check your assigned wallet and reservation"}{" "}
                in <Link href={`${prefix}/workflows?id=${task.id}`}>Workflow Garage</Link> before signing.
              </p>}
              <label>
                Deliverable and evidence
                <small>This text is public. Include the actual evidence the verifier needs.</small>
                <textarea rows={6} name="submission" maxLength={maxSubmission} required value={submission}
                  onChange={e => setWork({ id: task.id, text: e.target.value, owner: address })} />
              </label>
              {visual && <ImageCheck text={submission} add={text => setWork({ id: task.id, text, owner: address })} />}
              <WalletCheck address={address} funds={state.funds} />
              {!address && <button type="button" className="button outline" disabled={busy} onClick={connect}>
                <Wallet size={16} /> Connect worker wallet
              </button>}
              <button className="button primary" disabled={!address || busy || !!signingShortfall}>
                Sign and submit
              </button>
            </form>
          )}
          {((!task.rubric && task.rubricHash) || (!task.submission && task.submissionHash)) && (
            <form
              className="panel form"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void action(async () => {
                  if (!task.rubric && task.rubricHash)
                    await publish({
                      action: "rubric",
                      id: task.id,
                      value: {
                        category: data.get("category") || undefined,
                        title: data.get("title"),
                        clauses: String(data.get("clauses")).split(/\r?\n/),
                      },
                    });
                  if (!task.submission && task.submissionHash)
                    await publish({ action: "submission", id: task.id, value: data.get("submission") });
                  setNotice("Matching evidence published.");
                });
              }}
            >
              <h2>Restore published evidence</h2>
              {!task.rubric && (
                <>
                  <Category restore />
                  <label>
                    Original title
                    <input name="title" required maxLength={120} />
                  </label>
                  <label>
                    Original criteria
                    <textarea name="clauses" required rows={4} maxLength={2300} />
                  </label>
                </>
              )}
              {!task.submission && task.submissionHash && (
                <label>
                  Original submission
                  <textarea name="submission" required rows={5} maxLength={maxSubmission} />
                </label>
              )}
              <button className="button outline" disabled={busy}>
                Publish matching text
              </button>
            </form>
          )}
          {!readOnly && task.status === "HELD" && net && [task.worker,task.poster].includes(address) &&
            now < task.deadline+(state.config?.grace ?? 0) && !state.disputes?.some(note=>note.signer===address) && (
              <form className="panel form" onSubmit={event=>{
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void action(async()=>{
                  const reason = validateReviewHoldReason(data.get("dispute"));
                  if (!reason) throw new Error("Enter a public review request.");
                  const nonce = crypto.randomUUID(), expires = Date.now()+240000;
                  assertNetwork(net, v24);
                  const proof = await signNote(net,address,disputeText(net.realm,task,reason,nonce,expires),disputePurpose);
                  await publish({action:"dispute",id:task.id,address,value:{reason,nonce,expires,proof}});
                  setNotice("Signed review request published.");
                });
              }}>
                <h2>Request independent review</h2>
                <label>Public dispute reason<textarea name="dispute" maxLength={600} required/></label>
                <small>This request is visible to reviewers. Escrow continues under the existing chain deadline.</small>
                <button className="button outline" disabled={busy}>Sign review request</button>
              </form>
          )}
          {state.disputes && state.disputes.length > 0 && <section className="panel detail">
            <h3>Signed review requests</h3>
            {state.disputes.map(note=><div className="queue-row" key={note.signer}>
              <p>{note.reason}</p><code>{note.signer}</code><small>{new Date(note.time).toLocaleString()}</small>
            </div>)}
          </section>}
          {reviewable && task.status === "HELD" && net && (
            <form
              className="panel form"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                void action(async () => {
                  const reason = validateReviewHoldReason(new FormData(form).get("reason"));
                  if (!reason) throw new Error("Provide a public reason for extending the review.");
                  const nonce = crypto.randomUUID(),
                    expires = Date.now() + 240_000;
                  assertNetwork(net, v24);
                  const proof = await signNote(net, address, noteText(net.realm, task, reason, nonce, expires));
                  await publish({ action: "note", id: task.id, address, value: { reason, nonce, expires, proof } });
                  form.reset();
                  setNotice("Signed review note published. The escrow deadline is unchanged.");
                });
              }}
            >
              <h2>Keep on hold</h2>
              <label>
                Public reason
                <textarea required maxLength={600} name="reason" />
              </label>
              <small>Sign a public message without a transaction fee. The escrow deadline stays the same.</small>
              <button className="button outline" disabled={busy}>
                Sign review note
              </button>
            </form>
          )}
          {reviewable && (
            <form className="panel form" onSubmit={human} key={task.status}>
              <h2>Independent review</h2>
              {visual && task.submission && <ImageCheck text={task.submission} />}
              {task.status === "SUBMITTED" ? (
                <label>
                  Reason for referral
                  <textarea name="hold" maxLength={600} required />
                </label>
              ) : (
                <>
                  {task.rubric?.clauses.map((c, i) => (
                    <fieldset key={i}>
                      <legend>{c}</legend>
                      <label>
                        Finding
                        <select name={`pass${i}`} required defaultValue="">
                          <option value="" disabled>
                            Select a finding
                          </option>
                          <option value="yes">Pass</option>
                          <option value="no">Fail</option>
                        </select>
                      </label>
                      <label>
                        Reason
                        <input required maxLength={400} name={`reason${i}`} />
                      </label>
                    </fieldset>
                  ))}
                  <label>
                    Summary
                    <textarea required name="summary" maxLength={600} />
                  </label>
                </>
              )}
              <WalletCheck address={address} funds={state.funds} />
              <button
                className="button primary"
                disabled={busy || !!signingShortfall || (task.status !== "SUBMITTED" && (!task.rubric || !task.submission))}
              >
                {task.status === "SUBMITTED" ? "Sign hold" : "Sign verdict"}
              </button>
            </form>
          )}
          {task.proposedHash && (
            <section className="panel detail">
              <h3>{task.quorumThreshold ? "Verifier quorum proposal" : "Automated verdict proposal"}</h3>
              <p>{task.proposedApproved ? "Approval proposed" : "Rejection proposed"} · Challenge cutoff {new Date((task.challengeUntil ?? 0) * 1000).toLocaleString()}</p>
              <Digest label="Proposal commitment" value={task.proposedHash} />
              {task.proposal && <p>{task.proposal.summary}</p>}
              {task.disputeHash && <Digest label="Dispute commitment" value={task.disputeHash} />}
              {task.disputeReason && <p>{task.disputeReason}</p>}
              {task.status === "DISPUTED" && <p>Escrow stays locked during independent review.</p>}
              {task.status === "PROPOSED" && <p>Escrow stays locked until a verdict is finalized.</p>}
              {!readOnly && task.status === "PROPOSED" && now >= (task.challengeUntil ?? Infinity) && (
                <button className="button primary" disabled={busy || !address} onClick={() => void action(() =>
                  transact("FinalizeVerdict", [task.id, task.proposedHash!], 0, undefined, t => t.status === "SETTLED" || t.status === "REFUNDED"))}>
                  Finalize verdict
                </button>
              )}
            </section>
          )}
          {!readOnly && net && task.status === "PROPOSED" && now < (task.challengeUntil ?? 0) &&
            address === (task.proposedApproved ? task.poster : task.worker) && (
              <form className="panel form" onSubmit={(event) => {
                event.preventDefault();
                const reason = validateReviewHoldReason(new FormData(event.currentTarget).get("reason"));
                void action(async () => {
                  if (!reason) throw new Error("Enter a public reason and supporting evidence.");
                  const proposal = task.proposedHash!;
                  const digest = challengeHash(net.chainId, net.realm, task.id, proposal, reason);
                  await transact("OpenDispute", [task.id, proposal, digest], 0,
                    { action: "challenge", id: task.id, value: reason });
                });
              }}>
                <h3>Challenge the proposed verdict</h3>
                <label>Public reason and evidence<textarea required maxLength={600} name="reason" /></label>
                <button className="button outline" disabled={busy}>Open dispute with Adena</button>
              </form>
            )}
          {!readOnly && state.config?.challengeWindow && task.status === "OPEN" && address === task.poster && now < task.deadline && (
            <section className="panel detail">
              <h3>Cancel an unclaimed bounty</h3>
              <button className="button outline" disabled={busy} onClick={() => void action(() =>
                transact("CancelBounty", [task.id], 0, undefined, t => t.status === "REFUNDED" && t.method === "cancel"))}>
                Cancel and refund
              </button>
            </section>
          )}
          {reclaimable && (
            <section className="panel detail">
              <h3>Escrow has expired</h3>
              <button
                className="button primary"
                disabled={busy}
                onClick={() =>
                  void action(() =>
                    transact(
                      "Reclaim",
                      [task.id],
                      0,
                      undefined,
                      (t) => t.status === "REFUNDED" && t.method === "expiry",
                    ),
                  )
                }
              >
                Reclaim bounty
              </button>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function Digest({ label, value }: { label: string; value: string }): ReactNode {
  return value ? (
    <div>
      <span>{label}</span>
      <code>{value}</code>
    </div>
  ) : null;
}

function Category({ restore = false }: { restore?: boolean }) {
  return (
    <label>
      Category
      <select name="category" defaultValue={restore ? "" : "Content"}>
        {restore && <option value="">Legacy · no category</option>}
        {categories.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
    </label>
  );
}
