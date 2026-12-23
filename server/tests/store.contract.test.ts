import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, runMigrations, schema } from "../src/db/index.js";
import { computeMetrics } from "../src/console/metrics.js";
import { MemoryStore } from "../src/store/memory.js";
import { PgStore } from "../src/store/pg.js";
import type { NewConversation, Store } from "../src/store/types.js";
import { initialState } from "../src/agent/dialogue.js";
import { inArray, like } from "drizzle-orm";

const tag = `T${randomUUID().slice(0, 8)}`;

const sample = (over: Partial<NewConversation> = {}): NewConversation => ({
  awb: `${tag}-${randomUUID().slice(0, 6)}`, ndrId: null, tmsApiKey: "k", tmsKeyHash: "h", brand: "Wakefit", reasonCode: "CUSTOMER_NOT_REACHABLE",
  courierRemark: "no answer", customerName: "Asha Rao", customerPhone: "9000000000", phoneHash: `ph-${tag}-${randomUUID().slice(0, 6)}`, city: "Pune",
  codAmount: 499, attemptNo: 1, preferredLanguage: null, source: "eval",
  state: initialState({ reason: "CUSTOMER_NOT_REACHABLE", remark: "no answer", brand: "Wakefit", name: "Asha Rao", city: "Pune", line1: "1 MG Road", pincode: "411001", preferredLanguage: null }),
  ...over,
});

function contract(name: string, make: () => Store) {
  describe(`${name} store contract`, { timeout: 40_000 }, () => {
    const s = make();

    it("creates, reads and updates a conversation", async () => {
      const c = await s.createConversation(sample());
      expect(c.status).toBe("active");
      expect(c.mode).toBe("bot");
      const got = await s.getConversation(c.id);
      expect(got?.awb).toBe(c.awb);
      expect(got?.state.stage).toBe("collecting");
      const upd = await s.updateConversation(c.id, { status: "resolved", outcome: "reattempt", needsHuman: true });
      expect(upd.status).toBe("resolved");
      expect(upd.needsHuman).toBe(true);
      expect(upd.updatedAt.getTime()).toBeGreaterThanOrEqual(c.updatedAt.getTime());
      expect(await s.getConversation(randomUUID())).toBeNull();
    });

    it("filters conversations", async () => {
      const a = await s.createConversation(sample({ brand: `B${tag}`, reasonCode: "ADDRESS_ISSUE" }));
      await s.createConversation(sample({ brand: `B${tag}` }));
      await s.updateConversation(a.id, { language: "ta" });
      expect((await s.listConversations({ brand: `B${tag}` })).length).toBe(2);
      expect((await s.listConversations({ brand: `B${tag}`, reason: "ADDRESS_ISSUE" })).map((c) => c.id)).toEqual([a.id]);
      expect((await s.listConversations({ brand: `B${tag}`, language: "ta" })).length).toBe(1);
      expect((await s.listConversations({ q: a.awb })).length).toBe(1);
      expect((await s.listConversations({ q: "100%_nothing" })).length).toBe(0);
    });

    it("leaves archived backlog out of the list, but not out of search, and puts whoever needs a person first", async () => {
      const brand = `Z${tag}`;
      const old = await s.createConversation(sample({ brand }));
      const needs = await s.createConversation(sample({ brand }));
      const chat = await s.createConversation(sample({ brand }));
      await s.updateConversation(needs.id, { needsHuman: true, status: "handed_off" });
      await s.updateConversation(old.id, { status: "closed", outcome: "archived" });
      await s.updateConversation(chat.id, { language: "en" });
      expect((await s.listConversations({ brand })).map((c) => c.id)).toEqual([needs.id, chat.id]);
      expect((await s.listConversations({ brand, outcome: "archived" })).map((c) => c.id)).toEqual([old.id]);
      expect((await s.listConversations({ q: old.awb })).map((c) => c.id)).toEqual([old.id]);
      expect((await s.listConversations({ brand, limit: 1, offset: 1 })).map((c) => c.id)).toEqual([chat.id]);
    });

    it("keeps messages in order and the timeline per shipment", async () => {
      const c = await s.createConversation(sample());
      await s.addMessage({ conversationId: c.id, role: "agent", text: "hello" });
      await s.addMessage({ conversationId: c.id, role: "customer", text: "hi", meta: { lang: "en" } });
      expect((await s.listMessages(c.id)).map((m) => m.text)).toEqual(["hello", "hi"]);
      await s.addTimeline({ awb: c.awb, conversationId: c.id, type: "a" });
      await s.addTimeline({ awb: c.awb, type: "b", detail: { x: 1 } });
      const tl = await s.listTimeline(c.awb);
      expect(tl.map((t) => t.type)).toEqual(["a", "b"]);
      expect(tl[1]!.detail).toEqual({ x: 1 });
    });

    it("insertWrite is insert-or-get on the idempotency key", async () => {
      const c = await s.createConversation(sample());
      const key = `k-${randomUUID()}`;
      const w = { conversationId: c.id, awb: c.awb, action: "reattempt", payload: { date: "2026-12-23", slot: "morning" }, idemKey: key };
      const first = await s.insertWrite(w);
      expect(first.created).toBe(true);
      const again = await s.insertWrite(w);
      expect(again.created).toBe(false);
      expect(again.row.id).toBe(first.row.id);
      // concurrent inserts still yield exactly one row
      const key2 = `k-${randomUUID()}`;
      const racers = await Promise.all(Array.from({ length: 6 }, () => s.insertWrite({ ...w, idemKey: key2 })));
      expect(racers.filter((r) => r.created).length).toBe(1);
      const upd = await s.updateWrite(first.row.id, { status: "applied", attempts: 2, response: { ok: true } });
      expect(upd.status).toBe("applied");
      expect((await s.listWrites({ awb: c.awb, status: "applied" })).length).toBe(1);
      expect((await s.listWrites({ awb: c.awb, status: "pending" })).length).toBe(1);
    });

    it("tracks suppression by phone hash", async () => {
      const h = `ph-${randomUUID()}`;
      expect(await s.isSuppressed(h)).toBe(false);
      await s.suppress(h, "AWB1", "stop");
      await s.suppress(h, "AWB1", "stop"); // idempotent
      expect(await s.isSuppressed(h)).toBe(true);
      expect(await s.isSuppressed(h, "AWB1")).toBe(true);
      expect(await s.isSuppressed(h, "AWB2")).toBe(false);
    });

    it("finds due reminders only for active bot conversations", async () => {
      const past = new Date(Date.now() - 60_000);
      const due = await s.createConversation(sample());
      await s.updateConversation(due.id, { reminderDueAt: past });
      const human = await s.createConversation(sample());
      await s.updateConversation(human.id, { reminderDueAt: past, mode: "human" });
      const closed = await s.createConversation(sample());
      await s.updateConversation(closed.id, { reminderDueAt: past, status: "closed" });
      const future = await s.createConversation(sample());
      await s.updateConversation(future.id, { reminderDueAt: new Date(Date.now() + 3_600_000) });
      const ids = (await s.dueReminders(new Date(), 500)).map((c) => c.id);
      expect(ids).toContain(due.id);
      for (const x of [human, closed, future]) expect(ids).not.toContain(x.id);
    });

    it("finds takeovers that ran out, but not live ones or finished conversations", async () => {
      const past = new Date(Date.now() - 60_000), ahead = new Date(Date.now() + 60_000);
      const make = async (p: Parameters<Store["updateConversation"]>[1]) => (await s.updateConversation((await s.createConversation(sample())).id, p)).id;
      const lapsed = await make({ mode: "human", humanOwner: "asha", leaseUntil: past });
      const handed = await make({ mode: "human", humanOwner: "asha", leaseUntil: past, status: "handed_off" });
      const live = await make({ mode: "human", humanOwner: "asha", leaseUntil: ahead });
      const done = await make({ mode: "human", humanOwner: "asha", leaseUntil: past, status: "resolved" });
      const bot = await make({});
      const ids = (await s.lapsedTakeovers(new Date(), 500)).map((c) => c.id);
      expect(ids).toEqual(expect.arrayContaining([lapsed, handed]));
      for (const x of [live, done, bot]) expect(ids).not.toContain(x);
    });

    it("knows when the next thing is due", async () => {
      const early = new Date("2001-01-01T00:00:00Z"), later = new Date("2001-01-02T00:00:00Z"), first = new Date("2000-01-01T00:00:00Z");
      const make = async (p: Parameters<Store["updateConversation"]>[1]) => (await s.updateConversation((await s.createConversation(sample())).id, p)).id;
      // none of these count: finished, or a person's
      await make({ status: "closed", reminderDueAt: first });
      await make({ status: "resolved", mode: "human", leaseUntil: first });
      const reminder = await make({ reminderDueAt: later });
      expect(await s.nextDueAt()).toEqual(later);
      const hold = await make({ mode: "human", humanOwner: "asha", leaseUntil: early, reminderDueAt: first });
      expect(await s.nextDueAt()).toEqual(early);
      for (const id of [reminder, hold]) await s.updateConversation(id, { status: "closed" });
    });

    it("lists whoever is waiting for a person first, and nobody a colleague is already with", async () => {
      const brand = `W${tag}`;
      const make = async (p: Parameters<Store["updateConversation"]>[1]) => (await s.updateConversation((await s.createConversation(sample({ brand }))).id, p)).id;
      const past = new Date(Date.now() - 60_000), ahead = new Date(Date.now() + 60_000);
      const waiting = [
        await make({ status: "handed_off", needsHuman: true }),
        await make({ status: "handed_off", needsHuman: false, mode: "human", humanOwner: "asha", leaseUntil: past }),
        await make({ status: "no_reply", needsHuman: true }),
      ];
      const others = [
        await make({ status: "handed_off", needsHuman: true, mode: "human", humanOwner: "asha", leaseUntil: ahead }),
        await make({ status: "resolved", needsHuman: true }),
        await make({ status: "active" }),
      ];
      const ids = (await s.listConversations({ brand })).map((c) => c.id);
      expect(new Set(ids.slice(0, 3))).toEqual(new Set(waiting));
      expect(new Set((await s.listConversations({ brand, needsHuman: true })).map((c) => c.id))).toEqual(new Set(waiting));
      expect(new Set((await s.listConversations({ brand, needsHuman: false })).map((c) => c.id))).toEqual(new Set(others));
      const rows = (await s.statsRows()).filter((r) => r.brand === brand);
      expect(computeMetrics(rows, { usdInr: 85, msgCostInr: 0, gstRate: 0 }).needsHuman).toBe(3);
    });

    it("records model calls and totals the spend", async () => {
      const before = await s.llmSpendTotal();
      await s.recordLlmCall({ conversationId: null, purpose: "test", model: "m", promptTokens: 10, cachedTokens: 0, completionTokens: 5, costUsd: 0.000123, latencyMs: 9 });
      expect((await s.llmSpendTotal()) - before).toBeCloseTo(0.000123, 7);
    });

    it("gives the metrics rows with messages sent and model spend per conversation", async () => {
      const c = await s.createConversation(sample({ brand: `S${tag}` }));
      await s.addMessage({ conversationId: c.id, role: "agent", text: "hello" });
      await s.addMessage({ conversationId: c.id, role: "customer", text: "kal shaam" });
      await s.addMessage({ conversationId: c.id, role: "human", text: "booked" });
      await s.recordLlmCall({ conversationId: c.id, purpose: "test", model: "m", promptTokens: 10, cachedTokens: 0, completionTokens: 5, costUsd: 0.0005, latencyMs: 9 });
      const row = (await s.statsRows({ source: "eval" })).find((r) => r.id === c.id);
      expect(row?.brand).toBe(`S${tag}`);
      expect(row?.sent).toBe(2); // the agent's and the person's, not the customer's
      expect(Number(row?.llmUsd)).toBeCloseTo(0.0005, 7);
    });

    it("records calls newest first, and prices their lines as speech, not messages", async () => {
      const c = await s.createConversation(sample({ brand: `V${tag}` }));
      const at = (min: number) => new Date(Date.UTC(2026, 11, 22, 5, min));
      const a = await s.createCall({ conversationId: c.id, awb: c.awb, trigger: "auto", requestedBy: null, ringingUntil: at(1), createdAt: at(0) });
      expect(a).toMatchObject({ status: "ringing", answeredAt: null, turns: 0, costInr: 0 });
      await s.updateCall(a.id, { status: "missed", endedAt: at(1), endReason: "no_answer" });
      const b = await s.createCall({ conversationId: c.id, awb: c.awb, trigger: "ops", requestedBy: "Asha", ringingUntil: at(6), createdAt: at(5) });
      await s.updateCall(b.id, { status: "completed", answeredAt: at(5), endedAt: at(7), endReason: "finished", turns: 3, ttsChars: 420, sttSeconds: 11, costInr: 0.5203 });
      expect((await s.listCalls(c.id)).map((k) => [k.id, k.status])).toEqual([[b.id, "completed"], [a.id, "missed"]]);
      expect(await s.getCall(b.id)).toMatchObject({ requestedBy: "Asha", costInr: 0.5203, ttsChars: 420, sttSeconds: 11 });
      expect(await s.getCall(randomUUID())).toBeNull();
      await s.addMessage({ conversationId: c.id, role: "agent", text: "written" });
      await s.addMessage({ conversationId: c.id, role: "agent", text: "spoken", meta: { channel: "voice" } });
      const row = (await s.statsRows({ source: "eval" })).find((r) => r.id === c.id)!;
      expect(row).toMatchObject({ sent: 1, calls: 2, callsAnswered: 1 });
      expect(row.voiceInr).toBeCloseTo(0.5203, 4);
    });

    it("keeps an NDR inbox: dedupes, claims without overlap, reclaims dead claims, gives up after repeated failures", async (ctx) => {
      if (Object.keys(await s.inboxCounts()).length > 0 && name === "postgres") return ctx.skip(); // claims are global: only run on an empty inbox
      const ids = Array.from({ length: 6 }, (_, i) => `${tag}-N${i}`);
      const rows = ids.map((ndrId) => ({ ndrId, tmsKeyHash: "h", awb: `${tag}-A`, payload: { ndr_id: ndrId } }));
      expect(await s.enqueueNdrs(rows)).toBe(6);
      expect(await s.enqueueNdrs(rows)).toBe(0);
      expect((await s.knownNdrIds([...ids, "nope"])).size).toBe(6);
      const now = new Date();
      const [a, b] = await Promise.all([s.claimNdrs(3, now, 60_000), s.claimNdrs(3, now, 60_000)]);
      const got = [...a, ...b].map((r) => r.ndrId);
      expect(got).toHaveLength(6);
      expect(new Set(got).size).toBe(6);
      expect(a.every((r) => r.status === "claimed" && r.attempts === 1)).toBe(true);
      expect(await s.claimNdrs(3, now, 60_000)).toHaveLength(0); // all leased
      // a worker that died: its lease runs out and the rows come back
      const later = new Date(now.getTime() + 61_000);
      const again = await s.claimNdrs(10, later, 60_000);
      expect(again).toHaveLength(6);
      expect(again.every((r) => r.attempts === 2)).toBe(true);
      await s.finishNdr(ids[0]!, "done");
      await s.retryNdr(ids[1]!, "tms down");
      expect((await s.claimNdrs(10, later, 60_000)).map((r) => r.ndrId)).toEqual([ids[1]]); // only the retried one is free again
      let counts = await s.inboxCounts();
      expect(counts.done).toBe(1);
      // five attempts in total and it is marked failed
      for (let i = 0; i < 4; i++) {
        await s.retryNdr(ids[1]!, "still down");
        await s.claimNdrs(10, later, 60_000);
      }
      await s.retryNdr(ids[1]!, "still down");
      counts = await s.inboxCounts();
      expect(counts.failed).toBe(1);
      // clean the remaining claimed rows so they do not linger
      for (const id of ids.slice(2)) await s.finishNdr(id, "skipped");
    });

    it("keeps one row of rules per brand, and knows which brands have shipments", async () => {
      const name = `${tag}-Brand`;
      await s.saveBrand(name, { tone: "warm" }, "Asha");
      const r = await s.saveBrand(name, { tone: "formal", languages: ["en"] }, "Ravi");
      expect(r).toMatchObject({ name, config: { tone: "formal", languages: ["en"] }, updatedBy: "Ravi" });
      expect(r.updatedAt).toBeInstanceOf(Date);
      expect((await s.listBrands()).filter((b) => b.name === name)).toHaveLength(1);
      expect((await s.brandNames()).length).toBeGreaterThan(0);
    });

    it("serialises work on one conversation", async () => {
      const order: string[] = [];
      const a = s.withLock("x", async () => { await new Promise((r) => setTimeout(r, 20)); order.push("a"); });
      const b = s.withLock("x", async () => { order.push("b"); });
      await Promise.all([a, b]);
      expect(order).toEqual(["a", "b"]);
    });
  });
}

contract("memory", () => new MemoryStore());

// Hits the real database; only when asked. Migrates first (a no-op once applied, needed on CI's empty
// database) and cleans up the rows it created.
if (process.env.PG_TEST === "1") {
  const { db, close } = connect();
  beforeAll(() => runMigrations(db), 60_000);
  contract("postgres", () => new PgStore(db));
  afterAll(async () => {
    const convs = await db.select({ id: schema.conversations.id }).from(schema.conversations).where(like(schema.conversations.awb, `${tag}-%`));
    const ids = convs.map((c) => c.id);
    await db.delete(schema.llmCalls).where(like(schema.llmCalls.purpose, "test"));
    if (ids.length) {
      await db.delete(schema.calls).where(inArray(schema.calls.conversationId, ids));
      await db.delete(schema.messages).where(inArray(schema.messages.conversationId, ids));
      await db.delete(schema.timelineEvents).where(like(schema.timelineEvents.awb, `${tag}-%`));
      await db.delete(schema.tmsWrites).where(like(schema.tmsWrites.awb, `${tag}-%`));
      await db.delete(schema.conversations).where(inArray(schema.conversations.id, ids));
    }
    await db.delete(schema.ndrInbox).where(like(schema.ndrInbox.ndrId, `${tag}-%`));
    await db.delete(schema.suppressions).where(like(schema.suppressions.awb, "AWB1"));
    await db.delete(schema.llmCalls).where(like(schema.llmCalls.purpose, "test"));
    await db.delete(schema.suppressions).where(like(schema.suppressions.phoneHash, `ph-%`));
    await db.delete(schema.brands).where(like(schema.brands.name, `${tag}-%`));
    await close();
  });
}
