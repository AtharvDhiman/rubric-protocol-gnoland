import { expect, it } from "vitest";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { type TaskView, parseRubric, transactionHash, requiredFunds } from "../circuit";
import { hashRubricHex } from "../hash";
import { analytics, selectTasks } from "./dashboard";
import { eventRecords, matchesEvent } from "./receipts";
import { canonicalBytes } from "./notes";

const wallet = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5";
const rubric = { title: "Sample", clauses: ["Test"] };
const tasks = Array.from(
  { length: 26 },
  (_, i): TaskView => ({
    id: i.toString(16).padStart(32, "0"),
    poster: i % 2 ? wallet : "other",
    worker: "",
    signer: "",
    rubric: { ...rubric, category: i === 24 ? "Code" : "Content" },
    rubricHash: hashRubricHex(rubric),
    submissionHash: "",
    holdHash: "",
    verdictHash: "",
    amount: 1_000_000,
    deadline: 42,
    decidedAt: 0,
    confidence: 0,
    status: "OPEN",
    method: "",
    submission: null,
    verdict: null,
    hold: null,
    judgeNote: null,
  }),
);

it("binds new categories without breaking legacy commitments", () => {
  const code = parseRubric({ ...rubric, category: "Code" });
  expect(code).toBeTruthy();
  expect(hashRubricHex(code!)).not.toBe(hashRubricHex(rubric));
  expect(hashRubricHex(code!)).not.toBe(hashRubricHex({ ...rubric, category: "Content" }));
  expect(parseRubric({ ...rubric, category: "Unknown" })).toBeNull();
  expect(parseRubric(rubric)).toEqual(rubric);
});

it("applies wallet and category filters before pagination", () => {
  const list = (query: string) => selectTasks(tasks, new URLSearchParams(query), wallet, []);
  expect(list("category=Code").tasks).toEqual([tasks[24]]);
  expect(list("view=mine&role=Posted")).toMatchObject({ total: 13, more: true });
  expect(list("view=mine&page=1").tasks).toEqual([tasks[25]]);
  expect(list("view=mine&status=HELD").total).toBe(0);
  expect(selectTasks(tasks, new URLSearchParams("view=mine"), null, []).total).toBe(0);
  const reviewed = selectTasks(
    tasks,
    new URLSearchParams("view=mine&role=Reviewed"),
    wallet,
    [],
    [{ task: tasks[24].id, time: 5 }],
  );
  expect(reviewed.tasks).toEqual([tasks[24]]);
  expect(reviewed.activity[tasks[24].id][0].label).toBe("Signed review note");
});

it("counts rulings separately from expiry and rounds fees per task", () => {
  expect(
    analytics(
      [
        { ...tasks[0], amount: 999, status: "SETTLED", method: "ai", confidence: 81, verdictHash: "yes" },
        { ...tasks[1], status: "REFUNDED", method: "human", verdictHash: "no" },
        { ...tasks[2], status: "REFUNDED", method: "expiry" },
      ],
      200,
    ),
  ).toMatchObject({ fees: 19, returned: 2_000_000, ai: 1, humans: 1, confidence: 81, approval: 50, expired: 1 });
});

it("requires the transaction principal, reserve and storage cap", () => {
  expect(requiredFunds({ fee: 20000, balance: 0 }, 300000)).toBe(5320000);
});

it("checks committed events against their realm and task", () => {
  const event = {
    "@type": "/tm.Event",
    type: "Seal",
    pkg_path: "test",
    attrs: [
      { key: "id", value: tasks[0].id },
      { key: "rubric", value: tasks[0].rubricHash },
    ],
  };
  const result = { ResponseBase: { Error: null, Events: [event] } };
  expect(eventRecords(result, "other")).toEqual([]);
  expect(eventRecords({ ResponseBase: { Error: "failed", Events: [event] } }, "test")).toEqual([]);
  const receipt = { ...eventRecords(result, "test")[0], hash: "a".repeat(64), time: 1, height: 1 };
  expect(matchesEvent(tasks[0], receipt)).toBe(true);
  expect(matchesEvent(tasks[1], receipt)).toBe(false);
  expect(matchesEvent({ ...tasks[0], rubricHash: "wrong" }, receipt)).toBe(false);
});

it("normalizes gnokey and wallet hashes", () => {
  const hex = "ab".repeat(32);
  expect(transactionHash(Buffer.from(hex, "hex").toString("base64"))).toBe(hex);
  expect(transactionHash("0x" + hex.toUpperCase())).toBe(hex);
  expect(transactionHash("invalid")).toBeUndefined();
});

it("verifies the Adena SignArbitrary documentation example", () => {
  const doc = {
    chain_id: "gnoland-1",
    account_number: "0",
    sequence: "0",
    fee: { amount: [], gas: "0" },
    memo: "",
    msgs: [
      {
        type: "sign/MsgSignData",
        value: {
          signer: wallet,
          data: "Sign in to example.com\nNonce: 8f2c1b",
          origin: "https://example.com",
          purpose: "auth/SignIn",
        },
      },
    ],
  };
  const pub = Buffer.from("A+FhNtsXHjLfSJk1lB8FbiL4mGPjc50Kt81J7EKDnJ2y", "base64");
  const sig = Buffer.from(
    "JfD4s9UOBPnuLzTn3LSxezFATWR3FVSHeCX25jcNAUpYaC3Pt/mnilj794rPbwOt07/LXxofwxyuKq/L+HInBw==",
    "base64",
  );
  expect(secp256k1.verify(sig, canonicalBytes(doc), pub)).toBe(true);
  expect(secp256k1.verify(sig, canonicalBytes({ ...doc, chain_id: "dev" }), pub)).toBe(false);
});
