import type { AddressInfo } from "node:net";
import { createServer, type Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WebSocket as Client, WebSocketServer } from "ws";
import { Orchestrator } from "../src/agent/orchestrator.js";
import { fastConfirm, heuristicUnderstand } from "../src/agent/understand.js";
import { buildApp } from "../src/app.js";
import { computeMetrics } from "../src/console/metrics.js";
import { Signer } from "../src/console/session.js";
import { ConversationEvents } from "../src/lib/events.js";
import { chatToken } from "../src/routes/chat.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import type { NdrEvent } from "../src/tms/types.js";
import type { CallEvent } from "../src/voice/session.js";
import { PairedTranscriber } from "../src/voice/stt.js";
import { CallVoice, PhraseCache, RumikEngine, type VoiceEngine } from "../src/voice/tts.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
let seq = 0;
beforeAll(async () => {
  tms = new FakeTms(60);
  await tms.start();
});
afterAll(() => tms.stop());
beforeEach(() => {
  tms.applied.length = 0;
  tms.clearFaults();
  clock = new Date("2026-12-22T05:00:00Z"); // Tue 10:30 IST
});

let clock: Date;
const later = (min: number) => (clock = new Date(clock.getTime() + min * 60_000));

const ndr = (over: Partial<NdrEvent> = {}): NdrEvent => ({
  ndr_id: `NDR-V${seq++}`, awb: `AWB${String(seq % 60).padStart(4, "0")}`, brand: "Wakefit", reason_code: "CUSTOMER_NOT_REACHABLE", courier_remark: "no answer", attempt_no: 1,
  attempted_at: "2026-12-21T10:00:00Z", payment_mode: "COD", cod_amount: 499, customer: { name: "Kavya Sharma", phone: `70000${10000 + seq}`, preferred_language: "en" },
  address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" }, items: [], ...over,
});

function make(voice = true) {
  const store = new MemoryStore();
  const client = new TmsClient({ baseUrl: tms.baseUrl, apiKey: `voice-key-${seq++}`, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 });
  const understand = (async (text: string, state: Parameters<typeof fastConfirm>[1]) => ({
    understanding: fastConfirm(text, state) ?? heuristicUnderstand(text, { now: clock }), usage: null, source: "rule" as const,
  })) as never;
  const events = new ConversationEvents();
  const orch = new Orchestrator({ store, tmsFor: () => client, now: () => clock, understand, events, voice: voice ? { ringMs: 45_000, window: { start: "10:00", end: "21:00" } } : undefined });
  return { store, orch, client, events };
}
const polled = { source: "poller" as const, enforceWindow: true };
const types = async (s: MemoryStore, awb: string) => (await s.listTimeline(awb)).map((t) => t.type);

describe("calling a customer who does not reply", () => {
  it("reminder, then one call, then ops: and never a second call", async () => {
    const { orch, store } = make();
    const { conversation: c } = await orch.start(ndr(), "k", polled);
    later(121);
    await orch.runDue();
    expect((await store.listCalls(c.id)).length).toBe(0);
    later(121);
    await orch.runDue();
    const [call] = await store.listCalls(c.id);
    expect(call).toMatchObject({ status: "ringing", trigger: "auto" });
    expect((await store.getConversation(c.id))!.status).toBe("active");
    later(1);
    await orch.runDue();
    const after = (await store.getConversation(c.id))!;
    expect((await store.listCalls(c.id)).map((k) => k.status)).toEqual(["missed"]);
    expect(after).toMatchObject({ status: "no_reply", needsHuman: true, needsHumanReason: "no reply after one reminder and a missed call" });
    expect(await types(store, c.awb)).toEqual(["conversation_started", "contact_made", "reminder_sent", "call_placed", "call_missed", "handed_to_ops"]);
  });

  it("waits for calling hours", async () => {
    const { orch, store } = make();
    clock = new Date("2026-12-23T00:30:00Z"); // 06:00 IST: opener waits until 07:00, reminder 09:00... call not before 10:00
    const { conversation: c } = await orch.start(ndr(), "k", polled);
    clock = new Date("2026-12-23T01:31:00Z");
    await orch.runDue();
    await store.updateConversation(c.id, { reminderSent: true, reminderDueAt: clock });
    await orch.runDue();
    expect(await store.listCalls(c.id)).toHaveLength(0);
    expect((await store.getConversation(c.id))!.reminderDueAt!.toISOString()).toBe("2026-12-23T04:30:00.000Z");
  });

  it("never calls the grader's conversations, nor anyone when voice is off", async () => {
    for (const [on, source] of [[true, "eval"], [false, "poller"]] as const) {
      const { orch, store } = make(on);
      const { conversation: c } = await orch.start(ndr(), "k", { source, enforceWindow: false });
      await orch.tick(c.id, { force: true });
      await orch.tick(c.id, { force: true });
      expect(await store.listCalls(c.id)).toHaveLength(0);
      expect((await store.getConversation(c.id))!.needsHumanReason).toBe("no reply after one reminder");
    }
  });

  it("a call cut off by a restart is closed and the customer is not rung again", async () => {
    const { orch, store } = make();
    const { conversation: c } = await orch.start(ndr(), "k", polled);
    await orch.tick(c.id, { force: true });
    await orch.tick(c.id, { force: true });
    await orch.answerCall(c.id);
    later(7);
    await orch.runDue();
    expect((await store.listCalls(c.id)).map((k) => [k.status, k.endReason])).toEqual([["failed", "interrupted"]]);
    expect((await store.getConversation(c.id))!.status).toBe("no_reply");
  });
});

describe("placing a call by hand", () => {
  it("ops can call someone who went quiet, and the agent picks up from the open question", async () => {
    const { orch, store } = make(true);
    const { conversation: c } = await orch.start(ndr(), "k", polled);
    await orch.handleMessage(c.id, "tomorrow evening");
    await store.updateConversation(c.id, { reminderSent: true });
    await store.updateConversation(c.id, { status: "no_reply", outcome: "no_reply", needsHuman: true, state: { ...(await store.getConversation(c.id))!.state, stage: "handed_off", outcome: "no_reply" } });
    const r = await orch.placeCall(c.id, { trigger: "ops", agent: "Asha" });
    expect(r.call).toMatchObject({ status: "ringing", trigger: "ops", requestedBy: "Asha" });
    expect(r.conversation).toMatchObject({ status: "active", needsHuman: false, outcome: null });
    expect(r.conversation.state.stage).toBe("confirming");
    await orch.answerCall(c.id);
    const t = await orch.handleMessage(c.id, "yes", { channel: "voice" });
    expect(t.conversation.status).toBe("resolved");
    expect(tms.applied).toHaveLength(1);
  });

  it("refuses after STOP, once settled, and while someone else has the conversation", async () => {
    const { orch } = make();
    const a = (await orch.start(ndr(), "k", polled)).conversation;
    await orch.handleMessage(a.id, "STOP");
    await expect(orch.placeCall(a.id, { trigger: "ops", agent: "Asha" })).rejects.toMatchObject({ code: "forbidden" });
    const b = (await orch.start(ndr(), "k", polled)).conversation;
    await orch.takeover(b.id, "Ravi");
    await expect(orch.placeCall(b.id, { trigger: "ops", agent: "Asha" })).rejects.toMatchObject({ code: "conflict" });
    await expect(orch.placeCall(b.id, { trigger: "customer" })).rejects.toMatchObject({ code: "conflict" });
    await expect(orch.placeCall(b.id, { trigger: "ops", agent: "Ravi" })).resolves.toMatchObject({ conversation: { mode: "bot" } });
  });

  it("a declined call is not repeated", async () => {
    const { orch, store } = make();
    const { conversation: c } = await orch.start(ndr(), "k", polled);
    await orch.placeCall(c.id, { trigger: "ops", agent: "Asha" });
    await orch.declineCall(c.id);
    await orch.tick(c.id, { force: true });
    await orch.tick(c.id, { force: true });
    expect((await store.listCalls(c.id)).map((k) => k.status)).toEqual(["declined"]);
    expect((await store.getConversation(c.id))!.needsHumanReason).toBe("no reply, and the call was declined");
  });
});

// ---------------------------------------------------------------------------

/** Speech-like audio whose "words" are looked up by its length, so a fake transcriber can hear it. */
const utterance = (ms: number) => {
  const b = Buffer.alloc((16_000 * 2 * ms) / 1000);
  for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round((Math.floor(i / 2400) % 2 ? 4000 : 30) * Math.sin(i / 8)), i * 2);
  return b;
};

async function phone(o: { words?: Record<number, string>; lang?: string; engine?: Partial<VoiceEngine>; limits?: object } = {}) {
  const kit = make();
  const signer = new Signer("s");
  const spoken: string[] = [];
  const engine: VoiceEngine = {
    name: "rumik", close: () => undefined,
    speak: async (t, _l, onAudio) => { spoken.push(t); onAudio(Buffer.alloc(480)); }, ...o.engine,
  };
  const app = await buildApp({
    orch: kit.orch, store: kit.store, tmsFor: () => kit.client, evalHooks: false,
    chat: { events: kit.events, signer, now: () => clock.getTime() },
    voice: {
      signer, newVoice: () => new CallVoice({ rumik: engine }, new PhraseCache()), limits: { noInputMs: 5_000, ...o.limits },
      stt: { transcribe: async (pcm) => ({ text: o.words?.[Math.round(pcm.length / 32)] ?? "" }) },
    },
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  open.push(app);
  const { conversation: c } = await kit.orch.start(ndr({ customer: { name: "Kavya Sharma", phone: "7000099999", preferred_language: o.lang ?? "en" } }), "k", { source: "chat", enforceWindow: false });
  const token = chatToken(signer, c.id);
  const base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const connect = async (tok = token) => {
    const ws = new Client(`ws://${base}/api/call/${tok}/ws`);
    const events: (CallEvent | { type: "refused"; message: string })[] = [];
    let audio = 0;
    const waiters = new Set<() => void>();
    ws.on("message", (d: Buffer, bin: boolean) => { if (bin) audio += d.length; else events.push(JSON.parse(d.toString())); for (const w of waiters) w(); });
    const until = (type: string, n = 1) => new Promise<void>((ok, fail) => {
      const t = setTimeout(() => fail(new Error(`no ${n}x ${type}; got ${events.map((e) => e.type).join(",")}`)), 4000);
      const check = () => { if (events.filter((e) => e.type === type).length >= n) { clearTimeout(t); waiters.delete(check); ok(); } };
      waiters.add(check);
      check();
    });
    return { ws, events, until, audio: () => audio, says: () => events.filter((e) => e.type === "say").map((e) => (e as { text: string }).text) };
  };
  return { ...kit, app, c, token, connect, spoken, view: async () => (await app.inject({ method: "GET", url: `/api/chat/${token}` })).json() };
}
const open: { close(): Promise<unknown> }[] = [];
afterEach(async () => {
  for (const a of open.splice(0)) await a.close();
});

describe("a call from ring to goodbye", () => {
  it("rings on the chat page, talks, books the slot once and hangs up", async () => {
    const p = await phone({ words: { 900: "tomorrow evening please", 1200: "Yes." } });
    await p.orch.tick(p.c.id, { force: true });
    expect((await p.view()).skip).toBe("call");
    await p.app.inject({ method: "POST", url: `/api/chat/${p.token}/skip-wait` });
    expect((await p.view()).voice).toMatchObject({ canCall: false, call: { status: "ringing", trigger: "auto" } });

    const l = await p.connect();
    await l.until("listening");
    expect(l.events[0]).toMatchObject({ type: "ready", lang: "en", rate: 24_000 });
    expect(l.says()[0]).toMatch(/^Hello Kavya\. I'm an automated assistant calling from Wakefit/);
    expect(l.audio()).toBeGreaterThan(0);
    l.ws.send(utterance(900));
    await l.until("listening", 2);
    expect(l.says()[1]).toContain("Is that correct?");
    l.ws.send(utterance(1200));
    await l.until("ended");
    expect(l.events[l.events.length - 1]).toMatchObject({ reason: "finished", outcome: "reattempt" });
    expect(tms.applied).toHaveLength(1);

    const [call] = await p.store.listCalls(p.c.id);
    expect(call).toMatchObject({ status: "completed", endReason: "finished", turns: 2 });
    expect(call!.costInr).toBeGreaterThan(0);
    const msgs = await p.store.listMessages(p.c.id);
    expect(msgs.filter((m) => m.meta.channel === "voice").map((m) => m.role)).toEqual(["agent", "customer", "agent", "customer", "agent"]);
    expect((await p.view()).messages.filter((m: { spoken: boolean }) => m.spoken)).toHaveLength(5);
    // lines spoken on the call are paid for as speech, not as messages
    const m = computeMetrics(await p.store.statsRows(), { usdInr: 85, msgCostInr: 0.12, gstRate: 0.18 });
    expect(m.calls).toEqual({ placed: 1, answered: 1, rescued: 1 });
    expect(m.cost.messagesSent).toBe(2);
  });

  it("a silent line: asks once, says goodbye, and the conversation waits in the chat", async () => {
    const p = await phone({ limits: { noInputMs: 30 } });
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("ended");
    expect(l.says()).toHaveLength(3);
    expect(l.says()[1]).toMatch(/^Are you still there\?/);
    expect(l.events.at(-1)).toMatchObject({ reason: "no_input" });
    expect((await p.store.getConversation(p.c.id))!.status).toBe("active");
  });

  it("STOP said aloud ends the call and all contact", async () => {
    const p = await phone({ words: { 900: "stop calling me" } });
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("listening");
    l.ws.send(utterance(900));
    await l.until("ended");
    expect((await p.store.getConversation(p.c.id))!.status).toBe("opted_out");
    await expect(p.orch.placeCall(p.c.id, { trigger: "ops", agent: "Asha" })).rejects.toThrow();
  });

  it("switches language when asked, and typed words work when the microphone does not", async () => {
    const p = await phone();
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("listening");
    l.ws.send(JSON.stringify({ type: "text", text: "Hindi mein boliye" }));
    await l.until("listening", 2);
    expect(l.says()[1]).toMatch(/^ठीक है, हिंदी में बात करते हैं।/);
    l.ws.send(JSON.stringify({ type: "text", text: "kal shaam" })); // latin letters do not switch it back
    await l.until("listening", 3);
    expect(l.says()[2]).toContain("क्या यह सही है?");
  });

  it("a Hinglish call stays Hinglish although the transcript comes back in Devanagari", async () => {
    const p = await phone({ lang: "hinglish", words: { 900: "कल शाम को" } });
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("listening");
    l.ws.send(utterance(900));
    await l.until("listening", 2);
    expect(l.says()[1]).toContain("Kya ye sahi hai?");
  });

  it("talking over the agent stops the rest of what it was saying", async () => {
    let cut = 0;
    const slow: Partial<VoiceEngine> = {
      speak: (_t, _l, onAudio, signal) => new Promise((ok) => { onAudio(Buffer.alloc(480)); signal.addEventListener("abort", () => { cut++; ok(); }); }),
    };
    const p = await phone({ engine: slow });
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("say");
    l.ws.send(JSON.stringify({ type: "barge" }));
    await l.until("said");
    expect(cut).toBe(1);
  });

  it("a greeting or 'who is this?' gets an answer, not 'I didn't get that', and does not use up the customer's chances", async () => {
    const p = await phone({ words: { 600: "Hello?", 900: "Who is this?", 1200: "tomorrow evening" } });
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("listening");
    for (const [n, ms] of [[2, 600], [3, 900], [4, 1200]] as const) {
      l.ws.send(utterance(ms));
      await l.until("listening", n);
    }
    expect(l.says()[1]).toMatch(/^Hello, yes, I can hear you\. Please tell me a day/);
    expect(l.says()[2]).toMatch(/^Hello Kavya\. I'm an automated assistant calling from Wakefit/);
    expect(l.says()[3]).toContain("Is that correct?");
    expect((await p.store.getConversation(p.c.id))!.state.clarify).toBe(0);
    expect((await p.store.listMessages(p.c.id)).filter((m) => m.role === "customer").map((m) => m.text)).toEqual(["Hello?", "Who is this?", "tomorrow evening"]);
  });

  it("a word lost under our own voice is asked for again; it is never guessed", async () => {
    const p = await phone({ limits: { unsureMs: 20 } });
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("listening");
    l.ws.send(JSON.stringify({ type: "unsure" }));
    await l.until("listening", 2);
    expect(l.says()[1]).toMatch(/couldn't hear that clearly/);
    expect(tms.applied).toHaveLength(0);
  });

  it("if a noise cut us off, we ask again instead of leaving the line silent", async () => {
    const p = await phone({ engine: { speak: async (_t, _l, onAudio) => onAudio(Buffer.alloc(48_000)) } });
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const l = await p.connect();
    await l.until("listening");
    l.ws.send(JSON.stringify({ type: "barge" }));
    l.ws.send(Buffer.alloc(16_000));
    await l.until("say", 2);
    expect(l.says()[1]).toMatch(/couldn't hear that clearly/);
  });

  it("hanging up is recorded, and a call can only be answered once and only while it rings", async () => {
    const p = await phone();
    await p.orch.placeCall(p.c.id, { trigger: "customer" });
    const a = await p.connect();
    await a.until("listening");
    const b = await p.connect();
    await b.until("refused");
    a.ws.close();
    await expect.poll(async () => (await p.store.listCalls(p.c.id))[0]!.status).toBe("completed");
    expect((await p.store.listCalls(p.c.id))[0]!.endReason).toBe("hangup");
    const bad = await p.connect("nonsense");
    await bad.until("refused");
  });

  it("only demo chats can skip the wait", async () => {
    const p = await phone();
    const { conversation: real } = await p.orch.start(ndr(), "k", polled);
    const r = await p.app.inject({ method: "POST", url: `/api/chat/${chatToken(new Signer("s"), real.id)}/skip-wait` });
    expect(r.statusCode).toBe(422);
  });
});

describe("listening", () => {
  const pcm = Buffer.alloc(3200);
  const pair = (fast: string | Error, slow: string | Error, paid = true) => {
    let used = 0;
    const say = (x: string | Error) => (x instanceof Error ? Promise.reject(x) : Promise.resolve(x));
    const t = new PairedTranscriber({ listen: () => say(fast) }, { listen: async () => { used++; return { text: await say(slow), paid: { model: "m", usd: 0.001, ms: 1 } }; } }, () => paid);
    return { t, used: () => used };
  };
  const yes = (s: string) => s === "हाँ";

  it("takes the fast transcript for English and for a plain yes; waits for the accurate one otherwise", async () => {
    const a = pair("yes", "x");
    expect((await a.t.transcribe(pcm, "en")).text).toBe("yes");
    expect(a.used()).toBe(0);
    expect((await pair("हाँ", "slow").t.transcribe(pcm, "hi", yes)).text).toBe("हाँ");
    expect((await pair("50038", "560038").t.transcribe(pcm, "hi", yes)).text).toBe("560038");
  });
  it("survives either one failing, and stops paying once the budget is gone", async () => {
    expect((await pair("rough", new Error("down")).t.transcribe(pcm, "ta")).text).toBe("rough");
    expect((await pair(new Error("down"), "good").t.transcribe(pcm, "ta")).text).toBe("good");
    await expect(pair(new Error("down"), new Error("down")).t.transcribe(pcm, "ta")).rejects.toThrow();
    const b = pair("rough", "good", false);
    expect((await b.t.transcribe(pcm, "ta")).text).toBe("rough");
    expect(b.used()).toBe(0);
  });
});

describe("speaking", () => {
  let http: Server;
  let wss: WebSocketServer;
  const frames: Record<string, unknown>[] = [];
  let behave: (ws: Client, m: { text?: string; type?: string }) => void;
  let base = "";
  beforeAll(async () => {
    http = createServer((_q, s) => {
      const port = (http.address() as AddressInfo).port;
      s.setHeader("content-type", "application/json");
      s.end(JSON.stringify({ ws_url: `ws://127.0.0.1:${port}/ws`, token: "t" }));
    });
    wss = new WebSocketServer({ server: http });
    wss.on("connection", (ws) => ws.on("message", (d: Buffer) => {
      const m = JSON.parse(d.toString()) as { text?: string; type?: string };
      frames.push(m);
      behave(ws as unknown as Client, m);
    }));
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });
  afterAll(() => { wss.close(); http.close(); });
  beforeEach(() => { frames.length = 0; });

  it("keeps one socket per call and never lets a cut-off sentence leak into the next", async () => {
    behave = (ws, m) => {
      if (m.type === "cancel") return void setTimeout(() => { ws.send(Buffer.alloc(10, 9)); ws.send(JSON.stringify({ type: "cancelled" })); }, 20);
      ws.send(Buffer.alloc(3, 1)); // an odd chunk: half a sample is held back
      if (m.text!.includes("first")) return;
      ws.send(Buffer.alloc(5, 1));
      ws.send(JSON.stringify({ type: "done" }));
    };
    const e = new RumikEngine("k", base);
    const stop = new AbortController();
    const first = e.speak("first", "en", () => stop.abort(), stop.signal);
    await first;
    const got: Buffer[] = [];
    await e.speak("second", "en", (b) => got.push(b), new AbortController().signal);
    const all = Buffer.concat(got);
    expect(all.length).toBe(8);
    expect(all.includes(9)).toBe(false);
    expect(wss.clients.size).toBe(1);
    expect(frames.map((f) => f.type ?? f.text)).toEqual(["[neutral] first", "cancel", "[neutral] second"]);
    e.close();
  });

  it("falls back to the other voice when one fails before making a sound, and caches what worked", async () => {
    behave = (ws) => ws.send(JSON.stringify({ error: true, code: "BUSY" }));
    let n = 0;
    const cartesia: VoiceEngine = { name: "cartesia", close: () => undefined, speak: async (_t, _l, on) => { n++; on(Buffer.alloc(4)); } };
    const v = new CallVoice({ rumik: new RumikEngine("k", base), cartesia }, new PhraseCache());
    const sig = new AbortController().signal;
    expect(await v.say("hello", "hi", () => undefined, sig)).toBe(true);
    expect(await v.say("hello", "hi", () => undefined, sig)).toBe(true);
    expect(n).toBe(1);
    expect(v.chars).toEqual({ rumik: 5, cartesia: 5 });
    v.close();
  });

  it("says so when nothing can speak, so the page can fall back to captions", async () => {
    const dead: VoiceEngine = { name: "cartesia", close: () => undefined, speak: async () => { throw new Error("down"); } };
    expect(await new CallVoice({ cartesia: dead }, new PhraseCache()).say("hi", "ta", () => undefined, new AbortController().signal)).toBe(false);
  });
});
