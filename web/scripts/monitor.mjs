import { setTimeout as delay } from "node:timers/promises";

const token = process.env.RUBRIC_OPERATOR_TOKEN;
if (!token || token.length < 24) throw new Error("Set RUBRIC_OPERATOR_TOKEN before starting the monitor.");
const api = process.env.RUBRIC_API ?? "http://127.0.0.1:3000/api/circuit";
const periodic = process.argv.includes("--watch");

do {
  try {
    const response = await fetch(api, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "monitor" }),
      signal: AbortSignal.timeout(150_000),
    });
    if (!response.ok) throw new Error(`Monitor returned HTTP ${response.status}.`);
    const { results } = await response.json();
    if (results.length) console.log(JSON.stringify(results));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Monitor call failed.");
    if (!periodic) process.exitCode = 1;
  }
  if (periodic) await delay(20_000);
} while (periodic);
