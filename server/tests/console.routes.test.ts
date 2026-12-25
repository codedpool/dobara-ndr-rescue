import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { BrandBook } from "../src/agent/brand.js";
import { Orchestrator } from "../src/agent/orchestrator.js";
import { fastConfirm, heuristicUnderstand } from "../src/agent/understand.js";
import { computeMetrics } from "../src/console/metrics.js";
import { Signer } from "../src/console/session.js";
import { ConversationEvents } from "../src/lib/events.js";
import { MemoryStore } from "../src/store/memory.js";
import type { StatsRow } from "../src/store/types.js";
import { TmsClient } from "../src/tms/client.js";
import type { NdrEvent } from "../src/tms/types.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
let seq = 0;
beforeAll(async () => {
  tms = new FakeTms(40);
  await tms.start();
});
afterAll(async () => {
  await tms.stop();
});
beforeEach(() => {
  tms.applied.length = 0;
  tms.clearFaults();
});

let clock = new Date("2026-12-22T05:00:00Z"); // Tue 10:30 IST

async function setup(password: string | undefined = "s3cret") {
  const store = new MemoryStore();
  const client = new TmsClient({ baseUrl: tms.baseUrl, apiKey: `console-key-${seq++}`, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 });
  const understand = (async (text: string, state: Parameters<typeof fastConfirm>[1], o: { now?: Date } = {}) => ({
    understanding: fastConfirm(text, state) ?? heuristicUnderstand(text, { now: o.now ?? clock }), usage: null, source: "rule" as const,
  })) as never;
  const events = new ConversationEvents();
  const brands = new BrandBook(store);
  const orch = new Orchestrator({ store, tmsFor: () => client, now: () => clock, understand, events, brands });
  const app = await buildApp({
    orch, store, tmsFor: () => client, evalHooks: false,
    console: { brands, events, signer: new Signer("test-secret"), password, llmBudgetUsd: 3, cost: { usdInr: 85, msgCostInr: 0.12, gstRate: 0.18 } },
  });
  return { app, store, orch, events };
}

type App = Awaited<ReturnType<typeof setup>>["app"];
async function login(app: App, name = "Asha") {
  const r = await app.inject({ method: "POST", url: "/api/console/login", payload: { name, password: "s3cret" } });
  expect(r.statusCode).toBe(200);
  return String(r.headers["set-cookie"]).split(";")[0]!;
}

const ndr = (awb: string, over: Partial<NdrEvent> = {}): NdrEvent => ({
  ndr_id: `NDR-${seq++}`, awb, brand: "Wakefit", reason_code: "CUSTOMER_NOT_REACHABLE", courier_remark: "Phone switched off, no answer at door",
  attempt_no: 2, attempted_at: "2026-12-21T10:00:00Z", payment_mode: "COD", cod_amount: 499,
  customer: { name: "Kavya Sharma", phone: "9167021521", preferred_language: "en" }, address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" }, items: [],
  ...over,
} as NdrEvent);

describe("console auth", () => {
  it("everything needs a session; a wrong password is refused", async () => {
    const { app } = await setup();
    expect((await app.inject({ method: "GET", url: "/api/console/conversations" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/console/login", payload: { name: "Asha", password: "nope" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/console/login", payload: { name: "<script>", password: "s3cret" } })).statusCode).toBe(400);
    const cookie = await login(app);
    const me = await app.inject({ method: "GET", url: "/api/console/me", headers: { cookie } });
    expect(me.json()).toEqual({ name: "Asha", passwordProtected: true });
    // a tampered cookie is rejected
    const forged = cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
    expect((await app.inject({ method: "GET", url: "/api/console/me", headers: { cookie: forged } })).statusCode).toBe(401);
  });
});

describe("console data", () => {
  it("lists conversations with a masked phone and no secrets, and filters them", async () => {
    const { app, orch } = await setup();
    await orch.start(ndr("AWB0001"), "tms-secret-key", { source: "eval", enforceWindow: false });
    await orch.start(ndr("AWB0002", { reason_code: "ADDRESS_ISSUE", courier_remark: "Pincode mismatch" }), "tms-secret-key", { source: "poller", enforceWindow: false });
    const cookie = await login(app);
    const all = await app.inject({ method: "GET", url: "/api/console/conversations", headers: { cookie } });
    const body = all.body;
    expect(body).not.toContain("tms-secret-key");
    expect(body).not.toContain("9167021521");
    const items = all.json().items;
    expect(items).toHaveLength(2);
    expect(items[0].phone).toMatch(/•+1521$/);
    expect(items[0].lastMessage.role).toBe("agent");
    const filtered = await app.inject({ method: "GET", url: "/api/console/conversations?reason=ADDRESS_ISSUE&source=poller", headers: { cookie } });
    expect(filtered.json().items.map((i: { awb: string }) => i.awb)).toEqual(["AWB0002"]);
  });

  it("shows the transcript, timeline and writes; revealing the phone is logged", async () => {
    const { app, orch, store } = await setup();
    const { conversation } = await orch.start(ndr("AWB0003"), "k", { source: "eval", enforceWindow: false });
    await orch.handleMessage(conversation.id, "tomorrow morning");
    await orch.handleMessage(conversation.id, "yes");
    const cookie = await login(app);
    const d = (await app.inject({ method: "GET", url: `/api/console/conversations/${conversation.id}`, headers: { cookie } })).json();
    expect(d.conversation.status).toBe("resolved");
    expect(d.messages.map((m: { role: string }) => m.role)).toEqual(["agent", "customer", "agent", "customer", "agent"]);
    expect(d.writes).toHaveLength(1);
    expect(d.writes[0]).toMatchObject({ action: "reattempt", status: "applied" });
    expect(d.timeline.map((t: { type: string }) => t.type)).toContain("tms_write_applied");
    const contact = await app.inject({ method: "GET", url: `/api/console/conversations/${conversation.id}/contact`, headers: { cookie } });
    expect(contact.json().phone).toBe("9167021521");
    expect((await store.listTimeline("AWB0003")).find((t) => t.type === "phone_revealed")?.detail).toEqual({ agent: "Asha" });
  });
});

describe("human takeover and write-backs from the console", () => {
  it("a person takes over, replies, books a re-attempt through the ledger, and others are kept out", async () => {
    const { app, orch } = await setup();
    const { conversation: c } = await orch.start(ndr("AWB0004"), "k", { source: "poller", enforceWindow: false });
    const asha = await login(app, "Asha");
    const ravi = await login(app, "Ravi");
    const url = (p: string) => `/api/console/conversations/${c.id}/${p}`;
    expect((await app.inject({ method: "POST", url: url("messages"), headers: { cookie: asha }, payload: { text: "hi" } })).statusCode).toBe(409); // not taken over yet
    expect((await app.inject({ method: "POST", url: url("takeover"), headers: { cookie: asha } })).json().conversation.mode).toBe("human");
    expect((await app.inject({ method: "POST", url: url("takeover"), headers: { cookie: ravi } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: url("messages"), headers: { cookie: asha }, payload: { text: "Hi Kavya, Asha from the delivery desk." } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: url("messages"), headers: { cookie: asha }, payload: { text: "You get a 10% discount" } })).statusCode).toBe(422);

    // the same rules as the bot
    const outside = await app.inject({ method: "POST", url: url("actions"), headers: { cookie: asha }, payload: { action: "reattempt", date: "2026-12-29", slot: "morning" } });
    expect(outside.statusCode).toBe(422);
    const badPin = await app.inject({ method: "POST", url: url("actions"), headers: { cookie: asha }, payload: { action: "address", line1: "12 MG Road", landmark: "near SBI", pincode: "40001" } });
    expect(badPin.statusCode).toBe(422);
    expect(tms.applied).toHaveLength(0);

    const ok = await app.inject({ method: "POST", url: url("actions"), headers: { cookie: asha }, payload: { action: "reattempt", date: "2026-12-23", slot: "evening" } });
    expect(ok.json()).toMatchObject({ ok: true, conversation: { status: "resolved", outcome: "reattempt" } });
    expect(tms.shipment("AWB0004").next_attempt).toEqual({ date: "2026-12-23", slot: "evening" });
    // the same action again is not a second booking
    await app.inject({ method: "POST", url: url("actions"), headers: { cookie: asha }, payload: { action: "reattempt", date: "2026-12-23", slot: "evening" } });
    expect(tms.appliedFor("AWB0004", "reattempt")).toHaveLength(1);

    const released = await app.inject({ method: "POST", url: url("release"), headers: { cookie: asha } });
    expect(released.json().conversation.mode).toBe("bot");
  });

  it("a person can close a conversation by hand", async () => {
    const { app, orch } = await setup();
    const { conversation: c } = await orch.start(ndr("AWB0005"), "k", { source: "poller", enforceWindow: false });
    const cookie = await login(app);
    await app.inject({ method: "POST", url: `/api/console/conversations/${c.id}/takeover`, headers: { cookie } });
    const r = await app.inject({ method: "POST", url: `/api/console/conversations/${c.id}/resolve`, headers: { cookie }, payload: { status: "closed", note: "customer will collect from hub" } });
    expect(r.json().conversation).toMatchObject({ status: "closed", needsHuman: false });
  });
});

describe("metrics", () => {
  it("counts rescues, time to resolve and cost per rescued shipment", () => {
    const t = (min: number) => new Date(Date.UTC(2026, 11, 22, 5, min));
    const row = (o: Partial<StatsRow>): StatsRow => ({
      id: String(seq++), brand: "Wakefit", reasonCode: "CUSTOMER_NOT_REACHABLE", language: "en", status: "active", outcome: null, needsHuman: false, mode: "bot", leaseUntil: null, source: "poller", attemptedAt: null,
      startedAt: t(0), firstContactAt: t(1), resolvedAt: null, sent: 2, llmUsd: 0.0002, calls: 0, callsAnswered: 0, voiceInr: 0, ...o,
    });
    const m = computeMetrics(
      [
        row({ status: "resolved", outcome: "reattempt", resolvedAt: t(11) }),
        row({ status: "resolved", outcome: "prepaid", resolvedAt: t(31) }),
        row({ status: "resolved", outcome: "rto", resolvedAt: t(21) }),
        row({ status: "no_reply", outcome: "no_reply", needsHuman: true, firstContactAt: t(45) }),
        row({ firstContactAt: null }),
      ],
      { usdInr: 85, msgCostInr: 0.12, gstRate: 0.18 },
    );
    expect(m).toMatchObject({ conversations: 5, contacted: 4, rescued: 2, rescuedPct: 50, rto: 1, noReply: 1, needsHuman: 1, contactedWithin30Pct: 75 });
    // 21:30 and 06:00 IST: the clock starts at 07:00, when we may first write to anyone
    const night = (attempt: string, contact: string) => computeMetrics([row({ attemptedAt: new Date(attempt), firstContactAt: new Date(contact) })], { usdInr: 85, msgCostInr: 0, gstRate: 0 }).contactedWithin30Pct;
    expect(night("2026-12-21T16:00:00Z", "2026-12-22T01:35:00Z")).toBe(100);
    expect(night("2026-12-22T00:30:00Z", "2026-12-22T02:15:00Z")).toBe(0);
    expect(night("2026-12-21T15:20:00Z", "2026-12-22T01:45:00Z")).toBe(100); // 10 minutes in the evening, 15 in the morning
    expect(night("2026-12-21T05:00:00Z", "2026-12-22T05:00:00Z")).toBe(0);
    expect(m.resolveMinutesMedian).toBe(20);
    expect(m.cost.messagesSent).toBe(10);
    expect(m.cost.channelInr).toBeCloseTo(10 * 0.12 * 1.18, 2);
    expect(m.cost.perRescuedInr).toBeCloseTo((10 * 0.12 * 1.18 + 5 * 0.0002 * 85) / 2, 2);
  });

  it("the endpoint returns metrics plus the model budget", async () => {
    const { app, orch } = await setup();
    await orch.start(ndr("AWB0006"), "k", { source: "poller", enforceWindow: false });
    const cookie = await login(app);
    const m = (await app.inject({ method: "GET", url: "/api/console/metrics?source=poller", headers: { cookie } })).json();
    expect(m.conversations).toBe(1);
    expect(m.llmBudget.capUsd).toBe(3);
  });
});

describe("live updates", () => {
  it("streams an event when a conversation changes", async () => {
    const { app, orch } = await setup();
    const cookie = await login(app);
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as { port: number }).port;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/console/events`, { headers: { cookie }, signal: ctrl.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    await reader.read(); // ": connected"
    await orch.start(ndr("AWB0007"), "k", { source: "poller", enforceWindow: false });
    let got = "";
    while (!got.includes("AWB0007")) {
      const { value, done } = await reader.read();
      if (done) throw new Error("event stream closed early");
      got += new TextDecoder().decode(value);
    }
    expect(got).toContain("event: conversation");
    ctrl.abort();
    await app.close();
  });
});

describe("brand rules and pincodes from the desk", () => {
  it("saves a brand's rules, and the very next conversation follows them", async () => {
    const { app, orch } = await setup();
    const cookie = await login(app);
    const post = (url: string, payload: object) => app.inject({ method: "POST", url, headers: { cookie }, payload });
    await orch.start(ndr("AWB0001"), "k", { source: "eval", enforceWindow: false });
    const list = (await app.inject({ method: "GET", url: "/api/console/brands", headers: { cookie } })).json().items;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Wakefit", updatedBy: null, policy: { tone: "standard", calls: true } });

    const rules = { tone: "formal", languages: ["en"], actions: { address: true, prepaid: false, rto: true }, calls: false };
    const seen = (await post("/api/console/brands/preview", { brand: "Wakefit", policy: rules, lang: "hi" })).json();
    expect(seen.allowed).toBe(false); // Hindi is off, so the preview shows what a Hindi speaker would get
    expect(seen.messages[0].text).toMatch(/^Dear Kavya/);
    expect(seen.messages[0].text).not.toMatch(/online/);

    const saved = await post("/api/console/brands", { brand: "Wakefit", policy: rules });
    expect(saved.json().items[0]).toMatchObject({ updatedBy: "Asha", policy: rules });
    const next = await orch.start(ndr("AWB0002", { reason_code: "COD_NOT_READY", customer: { name: "Ravi K", phone: "9000000001", preferred_language: "hi" } } as never), "k", { source: "eval", enforceWindow: false });
    expect(next.messages[0]).toMatch(/^Dear Ravi/);
    expect(next.messages[0]).not.toMatch(/online/);
  });

  it("refuses rules that leave no language, an unknown brand, and anyone not signed in", async () => {
    const { app, orch } = await setup();
    const cookie = await login(app);
    await orch.start(ndr("AWB0003"), "k", { source: "eval", enforceWindow: false });
    const bad = await app.inject({ method: "POST", url: "/api/console/brands", headers: { cookie }, payload: { brand: "Wakefit", policy: { languages: [] } } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toMatch(/at least one language/);
    expect((await app.inject({ method: "POST", url: "/api/console/brands", headers: { cookie }, payload: { brand: "Nobody", policy: {} } })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/console/brands" })).statusCode).toBe(401);
  });

  it("an address NDR for a brand that keeps addresses to itself goes to the desk with one message sent", async () => {
    const { app, orch } = await setup();
    const cookie = await login(app);
    await orch.start(ndr("AWB0004"), "k", { source: "eval", enforceWindow: false });
    await app.inject({ method: "POST", url: "/api/console/brands", headers: { cookie }, payload: { brand: "Wakefit", policy: { actions: { address: false } } } });
    const r = await orch.start(ndr("AWB0005", { reason_code: "ADDRESS_ISSUE" } as never), "k", { source: "eval", enforceWindow: false });
    expect(r.messages[0]).toMatch(/support team will contact you/);
    expect(r.conversation).toMatchObject({ status: "handed_off", needsHuman: true, reminderDueAt: null });
  });

  it("tells the desk whether the courier delivers to a pincode, and asks the TMS once", async () => {
    const { app, orch } = await setup();
    const cookie = await login(app);
    tms.unserviceable.add("799999");
    const { conversation } = await orch.start(ndr("AWB0006"), "k", { source: "eval", enforceWindow: false });
    const ask = (pin: string) => app.inject({ method: "GET", url: `/api/console/conversations/${conversation.id}/pincode/${pin}`, headers: { cookie } });
    expect((await ask("400013")).json()).toMatchObject({ pincode: "400013", valid: true, serviceable: true });
    expect((await ask("799999")).json()).toMatchObject({ valid: true, serviceable: false });
    expect((await ask("12")).statusCode).toBe(400);
  });
});
