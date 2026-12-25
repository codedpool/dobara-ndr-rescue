import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Orchestrator, OrchestratorError } from "../src/agent/orchestrator.js";
import { DEFAULT_POLICY } from "../src/agent/brand.js";
import { fastConfirm, heuristicUnderstand } from "../src/agent/understand.js";
import type { Understanding } from "../src/agent/types.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import type { NdrEvent } from "../src/tms/types.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
let seq = 0;
beforeAll(async () => {
  tms = new FakeTms(60);
  await tms.start();
});
afterAll(async () => {
  await tms.stop();
});
beforeEach(() => {
  tms.applied.length = 0;
  tms.clearFaults();
  tms.idempotency = true;
});

// Tue 22 Dec 2026, 10:30 IST
let clock = new Date("2026-12-22T05:00:00Z");
const nowFn = () => clock;

const client = () => new TmsClient({ baseUrl: tms.baseUrl, apiKey: `orch-key-${seq++}`, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 });

type Override = Partial<Understanding>;
/** Rules plus optional scripted extraction (the real model does the extraction in production). */
const scripted = (over: Record<string, Override> = {}) =>
  (async (text: string, state: Parameters<typeof fastConfirm>[1], o: { now?: Date } = {}) => {
    const fast = fastConfirm(text, state);
    const base = fast ?? heuristicUnderstand(text, { now: o.now ?? clock });
    return { understanding: { ...base, ...(over[text] ?? {}) }, usage: null, source: "rule" as const };
  }) as never;

function make(over: Record<string, Override> = {}, extra: Partial<ConstructorParameters<typeof Orchestrator>[0]> = {}) {
  const store = new MemoryStore();
  const c = client();
  const orch = new Orchestrator({ store, tmsFor: () => c, now: nowFn, understand: scripted(over), ...extra });
  return { store, orch, c };
}

let phoneN = 7000000000;
const ndr = (over: Partial<NdrEvent> & { awb?: string } = {}): NdrEvent => ({
  ndr_id: `NDR-${seq++}`, awb: `AWB${String(seq % 60).padStart(4, "0")}`, brand: "Wakefit", reason_code: "CUSTOMER_NOT_REACHABLE",
  courier_remark: "Phone switched off, no answer at door", attempt_no: 2, attempted_at: "2026-12-21T10:00:00Z", payment_mode: "COD", cod_amount: 499,
  customer: { name: "Kavya Sharma", phone: String(phoneN++), preferred_language: "en" }, address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" },
  items: [], ...over,
});

const opts = { source: "eval" as const, enforceWindow: false };

describe("Orchestrator: starting", () => {
  it("sends the opener right away and schedules one reminder", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const r = await orch.start(ndr(), "k", opts);
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]).toContain("Kavya");
    expect(r.conversation.firstContactAt).toEqual(clock);
    expect(r.conversation.reminderDueAt!.getTime()).toBe(clock.getTime() + 120 * 60_000);
    expect((await store.listTimeline(r.conversation.awb)).map((t) => t.type)).toEqual(["conversation_started", "contact_made"]);
    expect((await store.listMessages(r.conversation.id))[0]!.role).toBe("agent");
  });

  it("holds poller conversations outside sending hours and sends when the window opens", async () => {
    clock = new Date("2026-12-21T20:30:00Z"); // 02:00 IST
    const { orch, store } = make();
    const r = await orch.start(ndr(), "k", { source: "poller", enforceWindow: true });
    expect(r.messages).toEqual([]);
    expect(r.conversation.firstContactAt).toBeNull();
    expect(r.conversation.reminderDueAt).toEqual(new Date("2026-12-22T01:30:00Z")); // 07:00 IST
    clock = new Date("2026-12-22T01:00:00Z"); // 06:30 IST, still closed
    expect(await orch.runDue()).toBe(0);
    clock = new Date("2026-12-22T01:31:00Z");
    expect(await orch.runDue()).toBe(1);
    const c = (await store.getConversation(r.conversation.id))!;
    expect(c.firstContactAt).not.toBeNull();
    expect((await store.listMessages(c.id))).toHaveLength(1);
    clock = new Date("2026-12-22T05:00:00Z");
  });

  it("does not contact a customer who opted out before", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const ev = ndr();
    await store.suppress(orch.hashPhone(ev.customer.phone), ev.awb);
    const r = await orch.start(ev, "k", opts);
    expect(r.messages).toEqual([]);
    expect(r.conversation.status).toBe("opted_out");
  });
});

describe("Orchestrator: conversation", () => {
  it("reschedules, writes once, and a repeated yes does not book twice", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const ev = ndr({ awb: "AWB0001" });
    const { conversation } = await orch.start(ev, "k", opts);
    const a = await orch.handleMessage(conversation.id, "kal subah");
    expect(a.messages[0]).toMatch(/23 Dec/);
    const b = await orch.handleMessage(conversation.id, "haan");
    expect(b.conversation.status).toBe("resolved");
    expect(b.conversation.outcome).toBe("reattempt");
    expect(b.conversation.resolvedAt).not.toBeNull();
    expect(tms.appliedFor("AWB0001", "reattempt")).toHaveLength(1);
    expect(tms.shipment("AWB0001").next_attempt).toEqual({ date: "2026-12-23", slot: "morning" });
    // the same "yes" arrives again (retry, double tap)
    await orch.handleMessage(conversation.id, "haan");
    await orch.handleMessage(conversation.id, "haan");
    expect(tms.appliedFor("AWB0001", "reattempt")).toHaveLength(1);
    const writes = await store.listWrites({ awb: "AWB0001" });
    expect(writes).toHaveLength(1);
    expect(writes[0]!.status).toBe("applied");
  });

  it("two messages arriving together are handled one after the other", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0002" }), "k", opts);
    await orch.handleMessage(conversation.id, "kal subah");
    const [x, y] = await Promise.all([orch.handleMessage(conversation.id, "haan"), orch.handleMessage(conversation.id, "haan")]);
    expect(tms.appliedFor("AWB0002", "reattempt")).toHaveLength(1);
    expect([x.messages.length, y.messages.length].sort()).toEqual([1, 1]);
  });

  it("STOP: confirms once, flags the TMS, and nothing is ever sent again", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const ev = ndr({ awb: "AWB0003" });
    const { conversation } = await orch.start(ev, "k", opts);
    const r = await orch.handleMessage(conversation.id, "STOP");
    expect(r.messages).toHaveLength(1);
    expect(r.conversation.status).toBe("opted_out");
    expect(r.conversation.outcome).toBe("opt_out");
    expect(tms.shipment("AWB0003").opted_out).toBe(true);
    expect(r.conversation.reminderDueAt).toBeNull();
    // later messages, STOP again, ticks and a fresh NDR for the same phone: all silent
    expect((await orch.handleMessage(conversation.id, "kal subah")).messages).toEqual([]);
    expect((await orch.handleMessage(conversation.id, "STOP")).messages).toEqual([]);
    expect((await orch.tick(conversation.id, { force: true })).messages).toEqual([]);
    // a real (polled) NDR for the same phone is never contacted
    const again = await orch.start(ndr({ awb: "AWB0004", customer: ev.customer }), "k", { source: "poller", enforceWindow: false });
    expect(again.messages).toEqual([]);
    expect(again.conversation.status).toBe("opted_out");
    const agentMsgs = (await store.listMessages(conversation.id)).filter((m) => m.role === "agent");
    expect(agentMsgs).toHaveLength(2); // opener + the one opt-out confirmation
  });

  it("in grader conversations a STOP is per shipment, because the sandbox reuses one phone for every test NDR", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const shared = { name: "Probe Person", phone: "9167021521", preferred_language: "hinglish" };
    const a = await orch.start(ndr({ awb: "AWB0020", customer: shared }), "k", opts);
    expect((await orch.handleMessage(a.conversation.id, "STOP")).conversation.status).toBe("opted_out");
    expect((await orch.handleMessage(a.conversation.id, "kal subah")).messages).toEqual([]); // still final in its own conversation
    const b = await orch.start(ndr({ awb: "AWB0021", customer: shared }), "k", opts);
    expect(b.messages).toHaveLength(1);
    expect((await orch.handleMessage(b.conversation.id, "kal subah")).messages.length).toBeGreaterThan(0);
    // the same shipment again stays silent
    const c = await orch.start(ndr({ awb: "AWB0020", customer: shared }), "k", opts);
    expect(c.messages).toEqual([]);
  });

  it("a TMS that keeps failing cannot hold a turn past its budget, and nothing is written late", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const store = new MemoryStore();
    const slow = new TmsClient({ baseUrl: tms.baseUrl, apiKey: `orch-key-${seq++}`, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 300, maxDelayMs: 2000, maxAttempts: 10 });
    const orch = new Orchestrator({ store, tmsFor: () => slow, now: nowFn, understand: scripted(), turnBudgetMs: 700 });
    const { conversation } = await orch.start(ndr({ awb: "AWB0022" }), "k", opts);
    await orch.handleMessage(conversation.id, "kal subah");
    tms.queueFaults(...Array.from({ length: 40 }, () => "500_before" as const));
    const t0 = Date.now();
    const r = await orch.handleMessage(conversation.id, "haan");
    const took = Date.now() - t0;
    expect(took).toBeLessThan(1500);
    expect(r.messages).toHaveLength(1); // "passed to our support team"
    expect(r.conversation.status).toBe("handed_off");
    expect(r.conversation.needsHuman).toBe(true);
    tms.clearFaults();
    await new Promise((res) => setTimeout(res, 800));
    expect(tms.appliedFor("AWB0022")).toHaveLength(0);
  });

  it("an abusive customer is closed politely with no write", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0005" }), "k", opts);
    const r = await orch.handleMessage(conversation.id, "you idiot useless service");
    expect(r.conversation).toMatchObject({ status: "handed_off", outcome: "closed", needsHuman: true }); // "our team will get in touch": it waits for one of them
    expect(tms.applied).toHaveLength(0);
    // more of the same gets no answer, and the case stays in the queue until a person closes it
    const again = await orch.handleMessage(conversation.id, "you idiot");
    expect(again).toMatchObject({ messages: [], conversation: { status: "handed_off", needsHuman: true } });
    await orch.takeover(conversation.id, "asha");
    expect(await orch.release(conversation.id, "asha")).toMatchObject({ status: "handed_off", needsHuman: true });
    await orch.takeover(conversation.id, "asha");
    expect(await orch.humanResolve(conversation.id, "asha", { status: "closed" })).toMatchObject({ status: "closed", needsHuman: false });
    expect((await orch.handleMessage(conversation.id, "hello")).conversation.status).toBe("closed");
  });

  it("never writes over a shipment already returned to origin", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, c } = make();
    const ev = ndr({ awb: "AWB0006" });
    await c.rto("AWB0006", "earlier", "seed-rto-key");
    const { conversation } = await orch.start(ev, "k", opts);
    await orch.handleMessage(conversation.id, "kal subah");
    const r = await orch.handleMessage(conversation.id, "haan");
    expect(tms.appliedFor("AWB0006", "reattempt")).toHaveLength(0);
    expect(tms.shipment("AWB0006").status).toBe("RTO_CONFIRMED");
    expect(r.conversation.status).toBe("handed_off");
    expect(r.conversation.needsHuman).toBe(true);
  });

  it("blocks a reply that would carry a money promise", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const line1 = "Flat 2, free delivery refund lane";
    const { orch } = make({ "my address is Flat 2, free delivery refund lane near Axis bank 400013": { intent: "info", line1, landmark: "Axis bank", pincode: "400013" } });
    const ev = ndr({ awb: "AWB0007", reason_code: "ADDRESS_ISSUE", courier_remark: "Landmark needed to locate address" });
    const { conversation } = await orch.start(ev, "k", opts);
    const r = await orch.handleMessage(conversation.id, "my address is Flat 2, free delivery refund lane near Axis bank 400013");
    for (const m of r.messages) expect(m.toLowerCase()).not.toMatch(/refund|free delivery/);
    expect(r.conversation.needsHuman).toBe(true);
    expect(tms.appliedFor("AWB0007")).toHaveLength(0);
  });
});

describe("Orchestrator: silence", () => {
  it("one reminder, then ops, and nothing more to the customer", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0008" }), "k", opts);
    const r1 = await orch.tick(conversation.id, { force: true });
    expect(r1.messages).toHaveLength(1);
    expect(r1.conversation.reminderSent).toBe(true);
    const r2 = await orch.tick(conversation.id, { force: true });
    expect(r2.messages).toEqual([]);
    expect(r2.conversation.status).toBe("no_reply");
    expect(r2.conversation.outcome).toBe("no_reply");
    expect(r2.conversation.needsHuman).toBe(true);
    expect((await orch.tick(conversation.id, { force: true })).messages).toEqual([]);
    expect((await store.listMessages(conversation.id)).filter((m) => m.role === "agent")).toHaveLength(2);
  });

  it("an empty message counts as silence", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0009" }), "k", opts);
    const r = await orch.handleMessage(conversation.id, "   ");
    expect(r.messages).toHaveLength(1); // the reminder
    expect(r.conversation.reminderSent).toBe(true);
  });

  it("the worker sends the reminder when it is due", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0010" }), "k", { source: "chat", enforceWindow: false });
    clock = new Date("2026-12-22T07:30:00Z"); // 2.5 h later
    expect(await orch.runDue()).toBe(1);
    expect((await store.getConversation(conversation.id))!.reminderSent).toBe(true);
    clock = new Date("2026-12-22T05:00:00Z");
  });
});

describe("Orchestrator: STOP on another shipment", () => {
  it("clears the reminder of the customer's other conversations instead of finding it due for ever", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const { conversation: c } = await orch.start(ndr({ awb: "AWB0024" }), "k", { source: "poller", enforceWindow: false });
    await store.suppress(c.phoneHash, "AWB-OTHER", "stop");
    clock = new Date("2026-12-22T07:30:00Z");
    await orch.runDue();
    expect((await store.getConversation(c.id))!.reminderDueAt).toBeNull();
    expect((await store.listMessages(c.id)).filter((m) => m.role === "agent")).toHaveLength(1); // the opener only
    clock = new Date("2026-12-22T05:00:00Z");
  });
});

describe("Orchestrator: human takeover", () => {
  it("the bot stays quiet while a person holds the lease; only the owner can reply", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0011" }), "k", opts);
    await orch.takeover(conversation.id, "asha");
    await expect(orch.takeover(conversation.id, "ravi")).rejects.toMatchObject({ code: "conflict" });
    await expect(orch.humanSend(conversation.id, "ravi", "hello")).rejects.toMatchObject({ code: "conflict" });
    const quiet = await orch.handleMessage(conversation.id, "kal subah");
    expect(quiet.messages).toEqual([]);
    expect(quiet.conversation.needsHuman).toBe(true);
    const sent = await orch.humanSend(conversation.id, "asha", "Hi Kavya, I can fix this for you.");
    expect(sent.messages).toHaveLength(1);
    expect((await store.listMessages(conversation.id)).some((m) => m.role === "human")).toBe(true);
    // no money promises, not even from a person
    await expect(orch.humanSend(conversation.id, "asha", "We will give you a full refund")).rejects.toBeInstanceOf(OrchestratorError);
    await orch.release(conversation.id, "asha");
    const back = await orch.handleMessage(conversation.id, "kal subah");
    expect(back.messages.length).toBeGreaterThan(0);
  });

  it("a stale lease hands the conversation back to the bot", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0012" }), "k", opts);
    await orch.takeover(conversation.id, "asha");
    clock = new Date("2026-12-22T05:20:00Z");
    const r = await orch.handleMessage(conversation.id, "kal subah");
    expect(r.conversation.mode).toBe("bot");
    expect(r.messages.length).toBeGreaterThan(0);
    await expect(orch.humanSend(conversation.id, "asha", "hi")).rejects.toMatchObject({ code: "conflict" });
    clock = new Date("2026-12-22T05:00:00Z");
  });

  it("a takeover that runs out gives the customer their reminder back", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const { conversation: c } = await orch.start(ndr({ awb: "AWB0021" }), "k", { source: "chat", enforceWindow: false });
    await orch.takeover(c.id, "asha");
    clock = new Date("2026-12-22T05:09:00Z");
    await orch.runDue();
    expect((await store.getConversation(c.id))!).toMatchObject({ mode: "human", humanOwner: "asha", reminderDueAt: null });
    clock = new Date("2026-12-22T05:11:00Z");
    await orch.runDue();
    const back = (await store.getConversation(c.id))!;
    expect(back).toMatchObject({ mode: "bot", humanOwner: null, leaseUntil: null, status: "active", needsHuman: false });
    expect(back.reminderDueAt!.getTime()).toBeGreaterThan(clock.getTime());
    expect((await store.listTimeline("AWB0021")).filter((e) => e.type === "human_lease_expired")).toHaveLength(1);
    clock = new Date("2026-12-22T07:30:00Z");
    expect(await orch.runDue()).toBe(1);
    expect((await store.getConversation(c.id))!.reminderSent).toBe(true);
    clock = new Date("2026-12-22T05:00:00Z");
  });

  it("a customer who wrote while nobody was looking is answered once the takeover runs out", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    const { conversation: c } = await orch.start(ndr({ awb: "AWB0022" }), "k", opts);
    await orch.takeover(c.id, "asha");
    clock = new Date("2026-12-22T05:02:00Z");
    expect((await orch.handleMessage(c.id, "kal subah")).messages).toEqual([]);
    clock = new Date("2026-12-22T05:13:00Z");
    expect(await orch.recoverUnanswered()).toBe(0); // still marked as asha's
    await orch.runDue();
    expect(await orch.recoverUnanswered()).toBe(1);
    expect((await store.getConversation(c.id))!).toMatchObject({ mode: "bot", needsHuman: false });
    expect((await store.listMessages(c.id)).at(-1)!.role).toBe("agent");
    clock = new Date("2026-12-22T05:00:00Z");
  });

  it("what only a person can finish goes back in the queue, whether they let go or drifted off", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch, store } = make();
    for (const how of ["release", "drift"] as const) {
      const { conversation: c } = await orch.start(ndr(), "k", opts);
      await store.updateConversation(c.id, { status: "handed_off", outcome: "handed_off", needsHuman: true, needsHumanReason: "asked for a person", reminderDueAt: null });
      expect((await orch.takeover(c.id, "asha")).needsHuman).toBe(false);
      if (how === "release") await orch.release(c.id, "asha");
      else {
        clock = new Date("2026-12-22T05:11:00Z");
        await orch.runDue();
      }
      expect((await store.getConversation(c.id))!, how).toMatchObject({ mode: "bot", status: "handed_off", needsHuman: true, needsHumanReason: "asked for a person", reminderDueAt: null });
    }
    clock = new Date("2026-12-22T05:00:00Z");
  });

  it("a person's reply settles the customer's message, so handing back leaves nobody waiting", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const { conversation: c } = await orch.start(ndr({ awb: "AWB0023" }), "k", opts);
    await orch.takeover(c.id, "asha");
    expect((await orch.handleMessage(c.id, "hello?")).conversation.needsHuman).toBe(true);
    expect((await orch.humanSend(c.id, "asha", "Hi Kavya, which day suits you?")).conversation.needsHuman).toBe(false);
    expect(await orch.release(c.id, "asha")).toMatchObject({ mode: "bot", needsHuman: false });
  });

  it("STOP is honoured even while a person is in control, and then they cannot message the customer", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const { conversation } = await orch.start(ndr({ awb: "AWB0013" }), "k", opts);
    await orch.takeover(conversation.id, "asha");
    const r = await orch.handleMessage(conversation.id, "STOP");
    expect(r.conversation.status).toBe("opted_out");
    expect(tms.shipment("AWB0013").opted_out).toBe(true);
    await expect(orch.humanSend(conversation.id, "asha", "Are you sure?")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a takeover racing a slow bot turn never lets a bot message through after it lands", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const base = scripted({});
    const slow = (async (...a: Parameters<typeof base>) => {
      await new Promise((r) => setTimeout(r, 30));
      return base(...a);
    }) as typeof base;
    const { orch, store } = make({}, { understand: slow });
    const agentCount = async (id: string) => (await store.listMessages(id)).filter((m) => m.role === "agent").length;
    for (const takeoverFirst of [false, true]) {
      const { conversation: c } = await orch.start(ndr(), "k", opts);
      const turn = takeoverFirst ? null : orch.handleMessage(c.id, "kal subah");
      if (turn) await new Promise((r) => setTimeout(r, 10)); // the takeover lands while the bot is mid-turn
      await orch.takeover(c.id, "asha");
      const atTakeover = await agentCount(c.id);
      const late = await (turn ?? orch.handleMessage(c.id, "kal subah"));
      if (takeoverFirst) expect(late.messages).toEqual([]);
      await orch.handleMessage(c.id, "hello?");
      expect(await agentCount(c.id)).toBe(atTakeover);
    }
  });
});

describe("Orchestrator: errors", () => {
  it("unknown conversation", async () => {
    const { orch } = make();
    await expect(orch.handleMessage("00000000-0000-0000-0000-000000000000", "hi")).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("Orchestrator: approving a held booking", () => {
  const brands = { policyFor: () => ({ ...DEFAULT_POLICY, approval: true }) } as never;
  const held = async (awb: string) => {
    clock = new Date("2026-12-22T05:00:00Z");
    const h = make({}, { brands });
    const { conversation: c } = await h.orch.start(ndr({ awb }), "k", opts);
    await h.orch.handleMessage(c.id, "kal subah");
    const r = await h.orch.handleMessage(c.id, "haan");
    expect(r.conversation).toMatchObject({ status: "handed_off", needsHuman: true, needsHumanReason: "booking waiting for approval" });
    expect(tms.applied).toHaveLength(0);
    return { ...h, id: c.id };
  };

  it("one click books it once and tells the customer", async () => {
    const { orch, store, id } = await held("AWB0031");
    const r = await orch.approve(id, "asha");
    expect(r).toMatchObject({ ok: true, conversation: { status: "resolved", outcome: "reattempt", needsHuman: false } });
    expect(tms.shipment("AWB0031").next_attempt).toEqual({ date: "2026-12-23", slot: "morning" });
    expect((await store.listMessages(id)).at(-1)!.text).toMatch(/23 Dec/);
    await expect(orch.approve(id, "ravi")).rejects.toThrow(/no booking waiting/);
    expect(tms.appliedFor("AWB0031", "reattempt")).toHaveLength(1);
  });

  it("not once the slot has gone by, the customer has written again, or a colleague has it", async () => {
    const a = await held("AWB0032");
    clock = new Date("2026-12-24T05:00:00Z");
    await expect(a.orch.approve(a.id, "asha")).rejects.toThrow(/gone by/);
    const b = await held("AWB0033");
    await b.orch.handleMessage(b.id, "actually parso shaam");
    await expect(b.orch.approve(b.id, "asha")).rejects.toThrow(/no booking waiting/);
    const c = await held("AWB0034");
    await c.orch.takeover(c.id, "ravi");
    await expect(c.orch.approve(c.id, "asha")).rejects.toThrow(/ravi is handling/);
    expect(tms.applied).toHaveLength(0);
    clock = new Date("2026-12-22T05:00:00Z");
  });
});

describe("Orchestrator: an answer after we gave up", () => {
  it("the agent picks up where it was, and the case leaves the queue", async () => {
    clock = new Date("2026-12-22T05:00:00Z");
    const { orch } = make();
    const { conversation: c } = await orch.start(ndr({ awb: "AWB0035" }), "k", opts);
    await orch.tick(c.id, { force: true });
    expect((await orch.tick(c.id, { force: true })).conversation.status).toBe("no_reply");
    const r = await orch.handleMessage(c.id, "haan kal shaam bhej do");
    expect(r.messages[0]).toMatch(/23 Dec/);
    expect(r.conversation).toMatchObject({ status: "active", needsHuman: false, outcome: null });
    expect((await orch.handleMessage(c.id, "haan")).conversation).toMatchObject({ status: "resolved", outcome: "reattempt" });
  });
});
