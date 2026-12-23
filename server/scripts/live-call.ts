/**
 * Holds real phone-style calls against a running server, with a synthetic customer: their lines are spoken by a
 * speech engine, sent as microphone audio, and everything the agent says back is timed and saved.
 *
 *   BASE=http://localhost:8080 npx tsx --env-file=../.env scripts/live-call.ts [outDir]
 *
 * Costs a few rupees of speech credit and uses the public demo endpoint (rate limited per visitor).
 */
import fs from "node:fs";
import path from "node:path";
import { wav } from "../src/voice/stt.js";
import { CartesiaEngine } from "../src/voice/tts.js";
import type { Lang } from "../src/agent/i18n.js";

const BASE = process.env.BASE ?? "http://localhost:8080";
const out = process.argv[2];
const CALLS: { name: string; lang: Lang; reason: string; lines: string[]; ifPincodeWrong?: string }[] = [
  { name: "english", lang: "en", reason: "CUSTOMER_NOT_REACHABLE", lines: ["Tomorrow evening would be good.", "Yes, that's correct."] },
  { name: "hinglish", lang: "hinglish", reason: "CUSTOMER_NOT_REACHABLE", lines: ["कल शाम को आ जाना भैया।", "हाँ, सही है।"] },
  { name: "hindi-address", lang: "hi", reason: "ADDRESS_ISSUE", lines: ["फ्लैट नंबर तीन सौ दो, शांति अपार्टमेंट, एसबीआई एटीएम के पास, पिनकोड पाँच छह शून्य शून्य तीन आठ।", "हाँ जी, सही है।"], ifPincodeWrong: "पिनकोड है, पाँच, छह, शून्य, शून्य, तीन, आठ।" },
  { name: "tamil", lang: "ta", reason: "CUSTOMER_NOT_REACHABLE", lines: ["நாளைக்கு மாலை வாங்க.", "ஆமாம், சரி."] },
];

const customer = new CartesiaEngine(process.env.CARTESIA_API_KEY!);
/** 24 kHz engine audio to 16 kHz microphone audio. */
async function spoken(text: string, lang: Lang): Promise<Buffer> {
  const parts: Buffer[] = [];
  await customer.speak(text, lang, (b) => parts.push(b), new AbortController().signal);
  const src = Buffer.concat(parts);
  const n = Math.floor(((src.length / 2) * 2) / 3);
  const dst = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const x = i * 1.5, k = Math.floor(x), f = x - k;
    const a = src.readInt16LE(k * 2), b = k * 2 + 3 < src.length ? src.readInt16LE(k * 2 + 2) : a;
    dst.writeInt16LE(Math.round(a + (b - a) * f), i * 2);
  }
  return dst;
}

async function call(c: (typeof CALLS)[number]) {
  const log: string[] = [];
  const start = (await (await fetch(`${BASE}/api/demo/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: c.reason, language: c.lang, name: "Kavya Sharma" }) })).json()) as { token?: string };
  if (!start.token) return [`${c.name}: could not start: ${JSON.stringify(start)}`];
  const post = (p: string) => fetch(`${BASE}/api/chat/${start.token}/${p}`, { method: "POST" });
  await post("skip-wait"); // the reminder
  await post("skip-wait"); // then the phone rings
  const lines = await Promise.all(c.lines.map((l) => spoken(l, c.lang)));
  const audio: Buffer[] = [];
  let sentAt = Date.now();
  let waiting = true;
  let next = 0;
  let last = "";
  const again = c.ifPincodeWrong ? await spoken(c.ifPincodeWrong, c.lang) : null;
  const ws = new WebSocket(`${BASE.replace(/^http/, "ws")}/api/call/${start.token}/ws`);
  ws.binaryType = "arraybuffer";
  await new Promise<void>((done) => {
    const t = setTimeout(() => { log.push("  timed out"); ws.close(); }, 50_000);
    ws.onclose = () => { clearTimeout(t); done(); };
    ws.onmessage = (e) => {
      if (typeof e.data !== "string") {
        if (waiting) log.push(`  first sound after ${Date.now() - sentAt} ms`);
        waiting = false;
        audio.push(Buffer.from(e.data as ArrayBuffer));
        return;
      }
      const m = JSON.parse(e.data) as Record<string, string>;
      if (m.type === "say") last = m.text!;
      if (m.type === "say") log.push(`  agent:    ${m.text}`);
      if (m.type === "heard") log.push(`  customer: ${m.text}   (${Date.now() - sentAt} ms to hear it)`);
      if (m.type === "said" && String(m.audio) === "false") log.push("  (no sound)");
      if (m.type === "refused" || m.type === "ended") log.push(`  ${m.type}: ${m.reason ?? m.message} ${m.outcome ?? ""}`);
      if (m.type === "ended") ws.close();
      if (m.type === "listening" && next < lines.length) {
        sentAt = Date.now();
        waiting = true;
        ws.send(new Uint8Array(again && /यह पिनकोड सही नहीं/.test(last) ? again : lines[next++]!));
      }
    };
  });
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, `call-${c.name}.wav`), wav(Buffer.concat(audio), 24_000));
  }
  return [`${c.name}`, ...log];
}

const only = process.env.ONLY?.split(",");
const results = await Promise.all(CALLS.filter((c) => !only || only.includes(c.name)).map(call));
console.log(results.map((r) => r.join("\n")).join("\n\n"));
