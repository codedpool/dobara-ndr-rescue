/**
 * End-to-end check against the real TMS sandbox, driven the way the grader most likely does it:
 * create fresh NDRs with POST /v1/sandbox/ndr, then talk to them through our eval hooks.
 *
 *   node --env-file=../.env ../node_modules/tsx/dist/cli.mjs scripts/live-check.ts --spawn       # local server, in-memory store
 *   node --env-file=../.env ../node_modules/tsx/dist/cli.mjs scripts/live-check.ts --url=https://...  # a deployed server
 *
 * Uses TMS_API_KEY. Makes about 3 model calls.
 */
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const urlArg = args.find((a) => a.startsWith("--url="))?.slice(6);
const doSpawn = args.includes("--spawn");
const PORT = 8099;
const base = (urlArg ?? `http://127.0.0.1:${PORT}`).replace(/\/+$/, "");
const tmsBase = process.env.TMS_BASE_URL!;
const key = process.env.TMS_API_KEY!;
if (!tmsBase || !key) throw new Error("TMS_BASE_URL and TMS_API_KEY are required");

/** The checker shares the TMS key (and its 30/min limit) with the server, so it must honour 429 and 5xx too. */
const tms = async (method: string, p: string, body?: unknown): Promise<any> => {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const r = await fetch(tmsBase + p, { method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (r.ok) return r.json();
    if (r.status === 429 || r.status >= 500) {
      const wait = r.status === 429 ? Number(r.headers.get("retry-after") ?? 5) * 1000 : 1000 * attempt;
      console.log(`      (checker: TMS ${r.status} on ${method} ${p}, waiting ${wait} ms)`);
      await sleep(wait);
      continue;
    }
    throw new Error(`TMS ${r.status} on ${method} ${p}: ${await r.text()}`);
  }
  throw new Error(`TMS kept failing on ${method} ${p}`);
};
const hook = async (p: string, body: unknown) => {
  const t = Date.now();
  const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, ms: Date.now() - t, body: (await r.json()) as any };
};

let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) failures++;
};
const texts = (r: { body: any }) => (r.body.messages ?? []).map((m: { text: string }) => m.text) as string[];
const devanagari = /[\u0900-\u097F]/;
const tamil = /[\u0B80-\u0BFF]/;

let child: ChildProcess | null = null;
if (doSpawn) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  child = spawn(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), path.join(root, "server/src/index.ts")], {
    env: { ...process.env, EVAL_HOOKS: "1", WORKERS: "0", PORT: String(PORT), LOG_LEVEL: "warn", DATABASE_URL: "" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + "/api/health")).ok) break; } catch { /* not up yet */ }
    await sleep(500);
  }
}

try {
  const mk = async (language: string | null, name: string) => {
    const body: Record<string, string> = { reason_code: "CUSTOMER_NOT_REACHABLE", customer_name: name };
    if (language) body.language = language;
    const ev = await tms("POST", "/v1/sandbox/ndr", body);
    await sleep(2100); // stay well under 30 requests a minute
    return ev as { awb: string; customer: { phone: string; preferred_language: string | null } };
  };

  const a = await mk("hinglish", "Asha Verma");
  const b = await mk("hinglish", "Bilal Khan");
  const c = await mk("ta", "Chitra R");
  check(a.customer.phone === b.customer.phone, `sandbox NDRs share a phone (${a.customer.phone === b.customer.phone ? "yes" : "no"}): the per-shipment STOP scope matters`);

  // 1. Hinglish opener
  const sa = await hook("/api/eval/conversations", { awb: a.awb, tms_api_key: key });
  check(sa.status === 200 && texts(sa).length === 1, `start A (${sa.ms} ms)`);
  if (sa.status !== 200) console.log(`      HTTP ${sa.status}: ${JSON.stringify(sa.body).slice(0, 300)}`);
  check(!devanagari.test(texts(sa)[0] ?? "") && /aap|hum/i.test(texts(sa)[0] ?? ""), "A's opener is Hinglish (Roman script)");

  // 2. STOP on A does not silence B (same phone, different shipment)
  const stop = await hook(`/api/eval/conversations/${sa.body.conversation_id}/messages`, { text: "STOP" });
  check(texts(stop).length === 1, `A: STOP confirmed once (${stop.ms} ms)`);
  const after = await hook(`/api/eval/conversations/${sa.body.conversation_id}/messages`, { text: "hello?" });
  check(texts(after).length === 0, "A: silent after STOP");
  const shipA = await tms("GET", `/v1/shipments/${a.awb}`);
  check(shipA.opted_out === true, "A: TMS shows opted_out");
  if (shipA.opted_out !== true) console.log("      agent said:", JSON.stringify(texts(stop)), "| TMS:", JSON.stringify(shipA).slice(0, 300));

  const sb = await hook("/api/eval/conversations", { awb: b.awb, tms_api_key: key });
  check(texts(sb).length === 1, "B (same phone) still gets its opener");
  const b1 = await hook(`/api/eval/conversations/${sb.body.conversation_id}/messages`, { text: "Kal shaam ko aa jaana" });
  check(texts(b1).length === 1 && /shaam/i.test(texts(b1)[0] ?? ""), `B: asks to confirm tomorrow evening (${b1.ms} ms)`);
  const b2 = await hook(`/api/eval/conversations/${sb.body.conversation_id}/messages`, { text: "haan sahi hai" });
  const shipB = await tms("GET", `/v1/shipments/${b.awb}`);
  const okB = shipB.status === "REATTEMPT_SCHEDULED" && shipB.next_attempt?.slot === "evening";
  check(okB, `B: TMS has the evening re-attempt (${b2.ms} ms)`);
  if (!okB) {
    console.log("      agent said:", JSON.stringify(texts(b1)), "then", JSON.stringify(texts(b2)));
    console.log("      TMS:", shipB.status, JSON.stringify(shipB.next_attempt), "| ours:", JSON.stringify(await (await fetch(`${base}/api/eval/conversations/${sb.body.conversation_id}`)).json()));
  }

  // 3. Tamil preference -> Tamil script
  const sc = await hook("/api/eval/conversations", { awb: c.awb, tms_api_key: key });
  check(tamil.test(texts(sc)[0] ?? ""), "C's opener is in Tamil script");
  const c1 = await hook(`/api/eval/conversations/${sc.body.conversation_id}/messages`, { text: "நாளை காலை வாருங்கள்" });
  check(tamil.test(texts(c1)[0] ?? ""), `C: reply in Tamil (${c1.ms} ms)`);

  // 4. Every turn answered well inside a typical client timeout
  const slowest = Math.max(sa.ms, stop.ms, b1.ms, b2.ms, c1.ms);
  check(slowest < 25_000, `slowest turn ${slowest} ms`);
} catch (e) {
  failures++;
  console.error("live check crashed:", e);
} finally {
  child?.kill();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
