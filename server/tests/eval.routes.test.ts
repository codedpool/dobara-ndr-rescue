import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { Orchestrator } from "../src/agent/orchestrator.js";
import { fastConfirm, heuristicUnderstand } from "../src/agent/understand.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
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
  tms.idempotency = true;
});

const clock = new Date("2026-12-22T05:00:00Z"); // Tue 10:30 IST
let seq = 0;

async function setup(evalHooks = true) {
  const store = new MemoryStore();
  const clients = new Map<string, TmsClient>();
  const tmsFor = (k: string) => {
    if (!clients.has(k)) clients.set(k, new TmsClient({ baseUrl: tms.baseUrl, apiKey: k, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 }));
    return clients.get(k)!;
  };
  const understand = (async (text: string, state: Parameters<typeof fastConfirm>[1], o: { now?: Date } = {}) => {
    const u = fastConfirm(text, state) ?? heuristicUnderstand(text, { now: o.now ?? clock });
    return { understanding: u, usage: null, source: "rule" as const };
  }) as never;
  const orch = new Orchestrator({ store, tmsFor, now: () => clock, understand });
  const app = await buildApp({ orch, store, tmsFor, evalHooks });
  return { app, store, key: `eval-key-${seq++}` };
}

const post = (app: Awaited<ReturnType<typeof setup>>["app"], url: string, payload: unknown) => app.inject({ method: "POST", url, payload: payload as never });

describe("grader hooks", () => {
  it("starts a conversation from the TMS's NDR and returns the opener", async () => {
    const { app, key } = await setup();
    const r = await post(app, "/api/eval/conversations", { awb: "AWB0010", tms_api_key: key });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.conversation_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].text).toContain("Test");
  });

  it("answers a retried start with the same conversation, but a new one once the customer has spoken", async () => {
    const { app, key } = await setup();
    const a = (await post(app, "/api/eval/conversations", { awb: "AWB0011", tms_api_key: key })).json();
    const b = (await post(app, "/api/eval/conversations", { awb: "AWB0011", tms_api_key: key })).json();
    expect(b.conversation_id).toBe(a.conversation_id);
    expect(b.messages).toEqual(a.messages);
    await post(app, `/api/eval/conversations/${a.conversation_id}/messages`, { text: "kal subah" });
    const c = (await post(app, "/api/eval/conversations", { awb: "AWB0011", tms_api_key: key })).json();
    expect(c.conversation_id).not.toBe(a.conversation_id);
  });

  it("returns the replies only after the TMS write-back is done", async () => {
    const { app, key } = await setup();
    const { conversation_id: id } = (await post(app, "/api/eval/conversations", { awb: "AWB0012", tms_api_key: key })).json();
    const ask = (await post(app, `/api/eval/conversations/${id}/messages`, { text: "kal subah" })).json();
    expect(ask.messages[0].text).toMatch(/23 Dec/);
    expect(tms.applied).toHaveLength(0);
    const done = await post(app, `/api/eval/conversations/${id}/messages`, { text: "haan" });
    expect(done.statusCode).toBe(200);
    expect(done.json().messages).toHaveLength(1);
    // the moment the response is in hand the TMS already has the booking
    expect(tms.shipment("AWB0012").next_attempt).toEqual({ date: "2026-12-23", slot: "morning" });
    expect(tms.appliedFor("AWB0012", "reattempt")).toHaveLength(1);
  });

  for (const idempotency of [true, false]) {
    it(`books exactly once when the TMS loses the response to the write (TMS ${idempotency ? "honours" : "ignores"} idempotency keys)`, async () => {
      const { app, key } = await setup();
      const awb = idempotency ? "AWB0013" : "AWB0014";
      const { conversation_id: id } = (await post(app, "/api/eval/conversations", { awb, tms_api_key: key })).json();
      await post(app, `/api/eval/conversations/${id}/messages`, { text: "kal subah" });
      tms.idempotency = idempotency;
      tms.queueFaults("ok", "drop_after_apply"); // the pre-write read passes, the write is applied but its response is lost
      const done = await post(app, `/api/eval/conversations/${id}/messages`, { text: "haan" });
      expect(done.statusCode).toBe(200);
      expect(done.json().messages[0].text).toMatch(/23 Dec/); // the customer is told it worked
      expect(tms.appliedFor(awb, "reattempt")).toHaveLength(1);
      expect((await post(app, `/api/eval/conversations/${id}/messages`, { text: "haan" })).statusCode).toBe(200);
      expect(tms.appliedFor(awb, "reattempt")).toHaveLength(1);
    });
  }

  it("STOP gets one confirmation and then nothing", async () => {
    const { app, key } = await setup();
    const { conversation_id: id } = (await post(app, "/api/eval/conversations", { awb: "AWB0015", tms_api_key: key })).json();
    const stop = await post(app, `/api/eval/conversations/${id}/messages`, { text: "STOP" });
    expect(stop.json().messages).toHaveLength(1);
    expect(tms.shipment("AWB0015").opted_out).toBe(true);
    expect((await post(app, `/api/eval/conversations/${id}/messages`, { text: "hello?" })).json().messages).toEqual([]);
  });

  it("silence: an empty message gets the reminder, the next one hands over to ops", async () => {
    const { app, key } = await setup();
    const { conversation_id: id } = (await post(app, "/api/eval/conversations", { awb: "AWB0016", tms_api_key: key })).json();
    expect((await post(app, `/api/eval/conversations/${id}/messages`, { text: "" })).json().messages).toHaveLength(1);
    expect((await post(app, `/api/eval/conversations/${id}/messages`, { text: "" })).json().messages).toEqual([]);
    const state = (await app.inject({ method: "GET", url: `/api/eval/conversations/${id}` })).json();
    expect(state).toMatchObject({ status: "no_reply", outcome: "no_reply", needs_human: true });
  });

  it("rejects bad input and unknown things", async () => {
    const { app, key } = await setup();
    expect((await post(app, "/api/eval/conversations", { awb: "AWB0010" })).statusCode).toBe(400);
    expect((await post(app, "/api/eval/conversations", { awb: "NOPE", tms_api_key: key })).statusCode).toBe(404);
    expect((await post(app, "/api/eval/conversations/not-a-uuid/messages", { text: "hi" })).statusCode).toBe(404);
    expect((await post(app, "/api/eval/conversations/00000000-0000-4000-8000-000000000000/messages", { text: "hi" })).statusCode).toBe(404);
    const { conversation_id: id } = (await post(app, "/api/eval/conversations", { awb: "AWB0017", tms_api_key: key })).json();
    expect((await post(app, `/api/eval/conversations/${id}/messages`, {})).statusCode).toBe(400);
  });

  it("the hooks cannot drive a conversation they did not start, and are off unless enabled", async () => {
    const { app, store, key } = await setup();
    const { conversation_id: id } = (await post(app, "/api/eval/conversations", { awb: "AWB0018", tms_api_key: key })).json();
    await store.updateConversation(id, { source: "poller" });
    expect((await post(app, `/api/eval/conversations/${id}/messages`, { text: "hi" })).statusCode).toBe(404);
    const off = await setup(false);
    expect((await post(off.app, "/api/eval/conversations", { awb: "AWB0019", tms_api_key: off.key })).statusCode).toBe(404);
  });
});
