import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { Orchestrator } from "../src/agent/orchestrator.js";
import { fastConfirm, heuristicUnderstand } from "../src/agent/understand.js";
import { Signer } from "../src/console/session.js";
import { ConversationEvents } from "../src/lib/events.js";
import type { ChatLimits } from "../src/routes/chat.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
let seq = 0;
beforeAll(async () => {
  tms = new FakeTms(5);
  await tms.start();
});
afterAll(async () => {
  await tms.stop();
});
beforeEach(() => {
  tms.applied.length = 0;
  tms.clearFaults();
});

const clock = new Date("2026-12-22T05:00:00Z"); // Tue 10:30 IST

async function setup(o: { demo?: boolean; limits?: Partial<ChatLimits> } = {}) {
  const store = new MemoryStore();
  const client = new TmsClient({ baseUrl: tms.baseUrl, apiKey: `chat-key-${seq++}`, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 });
  const understand = (async (text: string, state: Parameters<typeof fastConfirm>[1], u: { now?: Date } = {}) => ({
    understanding: fastConfirm(text, state) ?? heuristicUnderstand(text, { now: u.now ?? clock }), usage: null, source: "rule" as const,
  })) as never;
  const events = new ConversationEvents();
  const signer = new Signer("test-secret");
  const orch = new Orchestrator({ store, tmsFor: () => client, now: () => clock, understand, events });
  const app = await buildApp({
    orch, store, tmsFor: () => client, evalHooks: false,
    console: { events, signer, password: "pw", llmBudgetUsd: 3, cost: { usdInr: 85, msgCostInr: 0.12, gstRate: 0.18 } },
    chat: { events, signer, demoApiKey: o.demo === false ? undefined : "demo-key", limits: o.limits },
  });
  return { app, store, orch, signer };
}
type App = Awaited<ReturnType<typeof setup>>["app"];

async function startDemo(app: App, body: Record<string, unknown> = { reason: "CUSTOMER_NOT_REACHABLE", language: "en", name: "Kavya Sharma" }) {
  const r = await app.inject({ method: "POST", url: "/api/demo/start", payload: body });
  expect(r.statusCode).toBe(200);
  return r.json() as { token: string; path: string; awb: string };
}

describe("customer chat links", () => {
  it("an unknown, edited or console token opens nothing", async () => {
    const { app, signer } = await setup();
    expect((await app.inject({ method: "GET", url: "/api/chat/nonsense" })).statusCode).toBe(404);
    const { token } = await startDemo(app);
    const edited = token.slice(0, -2) + (token.endsWith("A") ? "BB" : "AA");
    expect((await app.inject({ method: "GET", url: `/api/chat/${edited}` })).statusCode).toBe(404);
    const consoleSession = signer.sign({ kind: "console", name: "Asha", cid: "x" });
    expect((await app.inject({ method: "GET", url: `/api/chat/${consoleSession}` })).statusCode).toBe(404);
  });

  it("the demo opens a sandbox NDR the poller will not pick up again, and greets the customer", async () => {
    const { app, store } = await setup();
    const { token, awb } = await startDemo(app);
    expect(awb).toMatch(/^SBX/);
    const view = await app.inject({ method: "GET", url: `/api/chat/${token}` });
    expect(view.body).not.toContain("9167021521");
    const v = view.json();
    expect(v.conversation).toMatchObject({ brand: "Wakefit", firstName: "Kavya", status: "active" });
    expect(v.messages).toHaveLength(1);
    expect(v.messages[0]).toMatchObject({ from: "bot" });
    expect(await store.claimNdrs(10, new Date(), 60_000)).toEqual([]);
    expect((await store.conversationsByAwb(awb))[0]!.source).toBe("chat");
  });

  it("the customer fixes the delivery through the link and the TMS is updated once", async () => {
    const { app } = await setup();
    const { token, awb } = await startDemo(app);
    const fixed = async () => (await app.inject({ method: "GET", url: `/api/chat/${token}` })).json().conversation.fixed;
    expect(await fixed()).toBe(false);
    const asked = (await app.inject({ method: "POST", url: `/api/chat/${token}/messages`, payload: { text: "tomorrow evening please" } })).json();
    expect(asked.quickReplies).toHaveLength(2); // waiting for a yes or no: offer both as buttons
    const done = (await app.inject({ method: "POST", url: `/api/chat/${token}/messages`, payload: { text: asked.quickReplies[0] } })).json();
    expect(done.quickReplies).toEqual([]);
    expect(done.conversation.status).toBe("resolved");
    expect(done.conversation.fixed).toBe(true);
    expect(done.messages.map((m: { from: string }) => m.from)).toEqual(["bot", "customer", "bot", "customer", "bot"]);
    expect(tms.appliedFor(awb, "reattempt")).toHaveLength(1);
    expect(tms.shipment(awb).next_attempt).toEqual({ date: "2026-12-23", slot: "evening" });
  });

  it("a person's reply shows as support and reaches the open chat page live", async () => {
    const { app, orch, store } = await setup();
    const { token, awb } = await startDemo(app);
    const conv = (await store.conversationsByAwb(awb))[0]!;
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as { port: number }).port;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/chat/${token}/events`, { signal: ctrl.signal });
    const reader = res.body!.getReader();
    await reader.read();
    await orch.takeover(conv.id, "Asha");
    await orch.humanSend(conv.id, "Asha", "Hi Kavya, Asha here from the delivery desk.");
    let got = "";
    while (!got.includes("event: update")) {
      const { value, done } = await reader.read();
      if (done) throw new Error("event stream closed early");
      got += new TextDecoder().decode(value);
    }
    ctrl.abort();
    const v = (await app.inject({ method: "GET", url: `/api/chat/${token}` })).json();
    expect(v.messages.at(-1)).toMatchObject({ from: "support", text: "Hi Kavya, Asha here from the delivery desk." });
    expect(JSON.stringify(v)).not.toContain("Asha\""); // ops names are not exposed as fields
    await app.close();
  });

  it("STOP on one demo shipment does not silence the next (the sandbox reuses one phone)", async () => {
    const { app } = await setup();
    const a = await startDemo(app);
    const stopped = (await app.inject({ method: "POST", url: `/api/chat/${a.token}/messages`, payload: { text: "STOP" } })).json();
    expect(stopped.conversation.optedOut).toBe(true);
    const after = (await app.inject({ method: "POST", url: `/api/chat/${a.token}/messages`, payload: { text: "hello?" } })).json();
    expect(after.messages.at(-1).from).toBe("customer"); // nothing more from us
    const b = await startDemo(app);
    const v = (await app.inject({ method: "GET", url: `/api/chat/${b.token}` })).json();
    expect(v.messages).toHaveLength(1);
    expect(v.conversation.status).toBe("active");
  });
});

describe("limits and switches", () => {
  it("rate limits messages per conversation and demo starts per visitor", async () => {
    const { app } = await setup({ limits: { messagesPerConversationPerMin: 2, demoStartsPerIpPerHour: 2 } });
    const { token } = await startDemo(app);
    for (let i = 0; i < 2; i++) expect((await app.inject({ method: "POST", url: `/api/chat/${token}/messages`, payload: { text: "kal" } })).statusCode).toBe(200);
    const third = await app.inject({ method: "POST", url: `/api/chat/${token}/messages`, payload: { text: "kal" } });
    expect(third.statusCode).toBe(429);
    expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);
    await startDemo(app);
    expect((await app.inject({ method: "POST", url: "/api/demo/start", payload: { reason: "COD_NOT_READY" } })).statusCode).toBe(429);
  });

  it("rejects bad demo input, and the demo can be switched off", async () => {
    const { app } = await setup();
    expect((await app.inject({ method: "POST", url: "/api/demo/start", payload: { reason: "LOST_IN_SPACE" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/demo/start", payload: { reason: "COD_NOT_READY", name: "<b>x</b>" } })).statusCode).toBe(400);
    const off = await setup({ demo: false });
    expect((await off.app.inject({ method: "GET", url: "/api/demo" })).json().enabled).toBe(false);
    expect((await off.app.inject({ method: "POST", url: "/api/demo/start", payload: { reason: "COD_NOT_READY" } })).statusCode).toBe(404);
  });

  it("ops can open the customer's side of any conversation, and that is logged", async () => {
    const { app, store } = await setup();
    const { awb } = await startDemo(app);
    const conv = (await store.conversationsByAwb(awb))[0]!;
    const login = await app.inject({ method: "POST", url: "/api/console/login", payload: { name: "Asha", password: "pw" } });
    const cookie = String(login.headers["set-cookie"]).split(";")[0]!;
    expect((await app.inject({ method: "POST", url: `/api/console/conversations/${conv.id}/chat-link` })).statusCode).toBe(401);
    const link = (await app.inject({ method: "POST", url: `/api/console/conversations/${conv.id}/chat-link`, headers: { cookie } })).json();
    expect((await app.inject({ method: "GET", url: `/api/chat/${link.token}` })).json().conversation.awb).toBe(awb);
    expect((await store.listTimeline(awb)).some((t) => t.type === "chat_link_issued")).toBe(true);
  });
});
