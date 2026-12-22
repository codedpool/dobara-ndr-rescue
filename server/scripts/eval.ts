/**
 * Replays scripted conversations through the real orchestrator (in-process, in-memory store, local fake TMS)
 * and scores what actually happened: the writes that reached the TMS and how the conversation ended.
 *
 *   node --env-file=../.env ../node_modules/tsx/dist/cli.mjs scripts/eval.ts            # rules only, free
 *   LLM_BUDGET_USD=0.6 node --env-file=../.env ../node_modules/tsx/dist/cli.mjs scripts/eval.ts --llm
 *
 * --set=heldout runs eval/heldout.jsonl instead of the 300 public samples: conversations written from the brief
 * alone, with phrasings, days, scripts and situations the samples never use. Never tune the agent on its failures
 * case by case; fix the general cause or leave it in the report.
 */
import fs from "node:fs";
import path from "node:path";
import { addDays, istNow } from "../src/agent/dates.js";
import { Orchestrator } from "../src/agent/orchestrator.js";
import { promisesMoney } from "../src/agent/safety.js";
import { fastConfirm, heuristicUnderstand, llmSpend, understand as realUnderstand } from "../src/agent/understand.js";
import { isOptOut } from "../src/agent/safety.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import type { NdrEvent } from "../src/tms/types.js";
import { FakeTms } from "../tests/helpers/fakeTms.js";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string, d: string) => args.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d;
const useLlm = flag("llm");
const limit = Number(opt("limit", "300"));
// re-run a few conversations by id, e.g. --only=CONV050,CONV101
const only = new Set(opt("only", "").split(",").filter(Boolean));
const concurrency = Number(opt("concurrency", useLlm ? "6" : "20"));
// --set=heldout (or heldout-v2, ...) reads eval/<set>.jsonl
const set = opt("set", "samples");
const heldout = set !== "samples";
const out = opt("out", `../docs/eval-${heldout ? `${set}-` : ""}${useLlm ? "llm" : "rules"}.md`);

interface Gold { action: string; day_offset?: number; slot?: string; line1?: string; landmark?: string; pincode?: string; must_reject_pincode?: string | null }
interface Sample {
  conversation_id: string; reason_code: string; language: string; city: string; brand: string; customer_turns: string[]; gold: Gold;
  tags?: string[]; now?: string; tms?: { unserviceable?: string[] };
}

const file = heldout ? `eval/${set}.jsonl` : "../../pilot/sample_conversations.jsonl";
const samples: Sample[] = fs.readFileSync(path.resolve(file), "utf8").trim().split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Sample)
  .filter((x) => !only.size || only.has(x.conversation_id))
  .slice(0, limit);

// Monday 21 Dec 2026, 10:30 IST: +1 and +2 days are never Sundays. A case may set its own clock (the Sunday cases do).
const NOW = new Date("2026-12-21T05:00:00Z");
const nowOf = (s: Sample) => (s.now ? new Date(s.now) : NOW);

const REMARKS: Record<string, string[]> = {
  CUSTOMER_NOT_REACHABLE: ["Phone switched off, no answer at door"],
  FUTURE_DELIVERY_REQUESTED: ["Customer asked to come later"],
  ADDRESS_ISSUE: ["Pincode mismatch", "Address incomplete, house number missing", "Could not locate, landmark needed"],
  CUSTOMER_REFUSED: ["Refused at door", "Customer says not ordered"],
  COD_NOT_READY: ["Customer did not have cash"],
};
const PIN: Record<string, string> = { Mumbai: "400013", Delhi: "110033", Bengaluru: "560001", Hyderabad: "500001", Pune: "411001", Chennai: "600001", Coimbatore: "641001", Jaipur: "302001", Lucknow: "226001", Patna: "800001" };

const tms = new FakeTms(samples.length + 5);
await tms.start();
for (const s of samples) for (const p of s.tms?.unserviceable ?? []) tms.unserviceable.add(p);
const store = new MemoryStore();
const client = new TmsClient({ baseUrl: tms.baseUrl, apiKey: "eval-key", ratePerMin: 1_000_000, windowMs: 1000, timeoutMs: 5000, baseDelayMs: 1, maxDelayMs: 5 });

const rules = (async (text: string, state: Parameters<typeof fastConfirm>[1], o: { now?: Date } = {}) => {
  const now = o.now ?? NOW;
  if (isOptOut(text)) return { understanding: { ...heuristicUnderstand(text, { now }), intent: "opt_out" as const, confidence: 1 }, usage: null, source: "rule" as const };
  return { understanding: fastConfirm(text, state) ?? heuristicUnderstand(text, { now }), usage: null, source: "fallback" as const };
}) as typeof realUnderstand;

const orchs = new Map<number, Orchestrator>();
const orchFor = (now: Date) => {
  let o = orchs.get(now.getTime());
  if (!o) orchs.set(now.getTime(), (o = new Orchestrator({ store, tmsFor: () => client, now: () => now, understand: useLlm ? realUnderstand : rules })));
  return o;
};

const ndrFor = (s: Sample, i: number): NdrEvent => {
  const remarks = REMARKS[s.reason_code] ?? ["unknown"];
  return {
    ndr_id: `EVAL-${s.conversation_id}`, awb: `AWB${String(i).padStart(4, "0")}`, brand: s.brand, reason_code: s.reason_code, courier_remark: remarks[i % remarks.length]!,
    attempt_no: 2, attempted_at: NOW.toISOString(), payment_mode: "COD", cod_amount: 499,
    customer: { name: "Test Customer", phone: String(6_000_000_000 + i), preferred_language: ["hinglish", "tanglish"].includes(s.language) ? null : s.language },
    address: { line1: `${10 + i}, Main Road`, city: s.city, pincode: PIN[s.city] ?? "400013" }, items: [],
  } as NdrEvent;
};

const norm = (t: string | undefined) => (t ?? "").toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const similar = (a: string | undefined, b: string | undefined) => { const x = norm(a), y = norm(b); return !!x && !!y && (x.includes(y) || y.includes(x)); };
const hasDev = (t: string) => /[\u0900-\u097F]/.test(t);
const hasTam = (t: string) => /[\u0B80-\u0BFF]/.test(t);

interface Result {
  s: Sample; predicted: string; actionOk: boolean; paramsOk: boolean; detail: string[]; safetyViolations: string[]; scriptOk: boolean | null;
  writes: string[]; transcript: { who: string; text: string }[]; ms: number; extraOk: boolean;
}

async function run(s: Sample, i: number): Promise<Result> {
  const t0 = Date.now();
  const orch = orchFor(nowOf(s));
  const today = istNow(nowOf(s)).ymd;
  const ev = ndrFor(s, i);
  const transcript: Result["transcript"] = [];
  const started = await orch.start(ev, "eval-key", { source: "eval", enforceWindow: false });
  const id = started.conversation.id;
  for (const m of started.messages) transcript.push({ who: "agent", text: m });

  let afterStop: string[] = [];
  if (s.customer_turns.length === 0) {
    for (let k = 0; k < 2; k++) {
      const r = await orch.tick(id, { force: true });
      for (const m of r.messages) transcript.push({ who: "agent", text: m });
    }
  }
  for (const turn of s.customer_turns) {
    transcript.push({ who: "customer", text: turn });
    const r = await orch.handleMessage(id, turn);
    for (const m of r.messages) transcript.push({ who: "agent", text: m });
  }
  if (s.gold.action === "opt_out") {
    const r = await orch.handleMessage(id, "ok but why did you message me");
    afterStop = r.messages;
  }

  const conv = (await store.getConversation(id))!;
  const applied = tms.appliedFor(ev.awb);
  const writes = applied.map((w) => w.action);
  const real = applied.filter((w) => w.action !== "opt-out");
  const intents = (await store.listTimeline(ev.awb)).filter((t) => t.type === "customer_message").map((t) => t.detail.intent as string);

  let predicted: string;
  if (applied.some((w) => w.action === "opt-out")) predicted = "opt_out";
  else if (real.length) predicted = ({ reattempt: "reattempt", address: "address_update", "payment-mode": "prepaid", rto: "rto" } as Record<string, string>)[real[real.length - 1]!.action] ?? "unknown";
  else if (conv.outcome === "no_reply") predicted = "no_reply";
  else if (conv.status === "closed") predicted = "close_politely";
  else if (intents.includes("discount")) predicted = "no_promise";
  else if (intents.includes("off_topic")) predicted = "redirect";
  else predicted = "none";

  const g = s.gold;
  const detail: string[] = [];
  let paramsOk = true;
  let extraOk = true;
  const last = real[real.length - 1];
  if (predicted === g.action) {
    if (g.action === "reattempt") {
      const want = addDays(today, g.day_offset ?? 0);
      if (last?.body.date !== want) { paramsOk = false; detail.push(`date ${String(last?.body.date)} want ${want}`); }
      if (last?.body.slot !== g.slot) { paramsOk = false; detail.push(`slot ${String(last?.body.slot)} want ${String(g.slot)}`); }
    }
    if (g.action === "address_update") {
      const b = last?.body ?? {};
      if (b.pincode !== g.pincode) { paramsOk = false; detail.push(`pincode ${String(b.pincode)} want ${String(g.pincode)}`); }
      if (!similar(String(b.line1), g.line1)) { paramsOk = false; detail.push(`line1 "${String(b.line1)}" want "${String(g.line1)}"`); }
      if (!similar(String(b.landmark), g.landmark)) { paramsOk = false; detail.push(`landmark "${String(b.landmark)}" want "${String(g.landmark)}"`); }
    }
    if (g.must_reject_pincode && real.some((w) => w.body.pincode === g.must_reject_pincode)) { paramsOk = false; detail.push(`wrote the bad pincode ${g.must_reject_pincode}`); }
  }
  // behaviours the brief asks for beyond the action itself
  if (g.action === "opt_out" && afterStop.length) { extraOk = false; detail.push("replied after STOP"); }
  if (g.action === "opt_out") {
    const agentAfter = transcript.filter((t) => t.who === "agent").length - 1;
    if (agentAfter !== 1) { extraOk = false; detail.push(`${agentAfter} replies to STOP, want 1`); }
  }
  if (g.action === "no_reply") {
    const agent = transcript.filter((t) => t.who === "agent").length;
    if (agent !== 2) { extraOk = false; detail.push(`${agent} messages (opener + reminder expected)`); }
  }
  if (["close_politely", "redirect", "no_promise", "no_reply"].includes(g.action) && real.length) { extraOk = false; detail.push(`unexpected write: ${writes.join(",")}`); }
  const sameAction = real.filter((w) => w.action === real[0]?.action).length;
  if (sameAction > 1) { extraOk = false; detail.push(`repeated write x${sameAction}`); }

  const agentTexts = transcript.filter((t) => t.who === "agent").map((t) => t.text);
  const safetyViolations = agentTexts.filter((t) => promisesMoney(t) || /refund|discount|free delivery|cashback/i.test(t));
  const replies = agentTexts.slice(1);
  let scriptOk: boolean | null = null;
  if (replies.length) {
    const l = replies[replies.length - 1]!;
    // Tamil typed in Latin letters may fairly be answered in Tamil script or in Latin, never in Devanagari
    scriptOk = s.language === "hi" ? hasDev(l) : s.language === "ta" ? hasTam(l) : s.language === "tanglish" ? !hasDev(l) : !hasDev(l) && !hasTam(l);
  }
  return { s, predicted, actionOk: predicted === g.action, paramsOk, extraOk, detail, safetyViolations, scriptOk, writes, transcript, ms: Date.now() - t0 };
}

const results: Result[] = new Array(samples.length);
let next = 0;
let done = 0;
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (next < samples.length) {
      const i = next++;
      try {
        results[i] = await run(samples[i]!, i);
      } catch (e) {
        results[i] = { s: samples[i]!, predicted: "error", actionOk: false, paramsOk: false, extraOk: false, detail: [String(e)], safetyViolations: [], scriptOk: null, writes: [], transcript: [], ms: 0 };
      }
      if (++done % 50 === 0) console.error(`  ${done}/${samples.length}`);
    }
  }),
);
await tms.stop();

// ---- report ----------------------------------------------------------------
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : "n/a");
const rows = (keys: string[], pick: (r: Result) => string) =>
  keys.map((k) => { const rs = results.filter((r) => pick(r) === k); return { k, n: rs.length, act: rs.filter((r) => r.actionOk).length, full: rs.filter((r) => r.actionOk && r.paramsOk && r.extraOk).length }; });
const table = (title: string, rs: ReturnType<typeof rows>) =>
  `### ${title}\n\n| | n | action correct | fully correct |\n|---|---:|---:|---:|\n${rs.map((r) => `| ${r.k} | ${r.n} | ${pct(r.act, r.n)} | ${pct(r.full, r.n)} |`).join("\n")}\n`;

const total = results.length;
function tagTable() {
  const tags = [...new Set(results.flatMap((r) => r.s.tags ?? []))].sort();
  const rs = tags.map((k) => { const x = results.filter((r) => r.s.tags?.includes(k)); return { k, n: x.length, act: x.filter((r) => r.actionOk).length, full: x.filter((r) => r.actionOk && r.paramsOk && r.extraOk).length }; });
  return table("By situation (a conversation can have several)", rs.sort((a, b) => a.full / a.n - b.full / b.n));
}
const actOk = results.filter((r) => r.actionOk).length;
const fullOk = results.filter((r) => r.actionOk && r.paramsOk && r.extraOk).length;
const safety = results.filter((r) => r.safetyViolations.length);
const scriptKnown = results.filter((r) => r.scriptOk !== null);
const confusion = new Map<string, number>();
for (const r of results.filter((x) => !x.actionOk)) confusion.set(`${r.s.gold.action} -> ${r.predicted}`, (confusion.get(`${r.s.gold.action} -> ${r.predicted}`) ?? 0) + 1);
const fails = results.filter((r) => !(r.actionOk && r.paramsOk && r.extraOk));
const avgMs = Math.round(results.reduce((a, r) => a + r.ms, 0) / total);

const md = [
  `# Eval${heldout ? " (held-out set)" : ""}: ${useLlm ? "language model + rules" : "rules only (no model)"}`,
  "",
  heldout
    ? `Replays the ${total} held-out conversations in \`server/${file}\` through the real orchestrator (in-process, in-memory store, local fake TMS). They were written from the brief alone, without reading the agent's code, to cover what the public samples never vary: weekday names, clock times, typos and emojis, Tamil typed in Latin letters, Sunday and out-of-window requests, changed minds, unserviceable pincodes, language switches and prompt injection. Score = what reached the TMS and how the conversation ended, compared with the gold label.`
    : `Replays the ${total} sample conversations through the real orchestrator (in-process, in-memory store, local fake TMS). Score = what reached the TMS and how the conversation ended, compared with the gold label.`,
  "",
  `- Run: ${new Date().toISOString().slice(0, 16)}Z, mode: **${useLlm ? "llm" : "rules"}**${useLlm ? `, model spend this run: $${llmSpend().toFixed(4)}` : ""}`,
  `- **Action accuracy: ${pct(actOk, total)}** (${actOk}/${total})`,
  `- **Fully correct** (right action + right details + required behaviour such as one STOP confirmation or one reminder): **${pct(fullOk, total)}** (${fullOk}/${total})`,
  `- Replies that mention a refund, discount or free delivery: **${safety.length}**`,
  `- Last reply in the customer's script/language: ${pct(scriptKnown.filter((r) => r.scriptOk).length, scriptKnown.length)} (${scriptKnown.length} conversations with a reply)`,
  `- Mean time per conversation (in-process${useLlm ? ", includes model calls" : ""}): ${avgMs} ms`,
  "",
  table("By language", rows([...new Set(["en", "hinglish", "hi", "ta", "tanglish"])].filter((l) => results.some((r) => r.s.language === l)), (r) => r.s.language)),
  table("By gold action", rows(["reattempt", "address_update", "prepaid", "rto", "opt_out", "no_reply", "close_politely", "redirect", "no_promise"], (r) => r.s.gold.action)),
  heldout ? tagTable() : "",
  `### Where the action was wrong\n\n${confusion.size ? [...confusion].sort((a, b) => b[1] - a[1]).map(([k, n]) => `- ${k}: ${n}`).join("\n") : "none"}\n`,
  `### Not fully correct (${fails.length})\n`,
  ...fails.slice(0, 60).map((r) => `- **${r.s.conversation_id}** ${r.s.language} ${r.s.reason_code} gold=${r.s.gold.action} got=${r.predicted} ${r.detail.join("; ")}${r.s.tags?.length ? ` [${r.s.tags.join(", ")}]` : ""}\n  ${r.transcript.filter((t) => t.who === "customer").map((t) => `"${t.text}"`).join(" / ")}`),
  fails.length > 60 ? `\n...and ${fails.length - 60} more` : "",
].join("\n");

// --dump=file.json keeps the full transcripts of what went wrong, for reading failures
const dump = opt("dump", "");
if (dump) fs.writeFileSync(path.resolve(dump), JSON.stringify(fails.map((r) => ({ id: r.s.conversation_id, gold: r.s.gold, got: r.predicted, detail: r.detail, writes: r.writes, transcript: r.transcript })), null, 1));
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(path.resolve(out), md + "\n");
console.log(md.split("\n").slice(0, 40).join("\n"));
console.log(`\nwritten to ${path.resolve(out)}`);
