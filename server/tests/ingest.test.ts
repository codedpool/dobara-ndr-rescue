import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Orchestrator } from "../src/agent/orchestrator.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import { keyHash } from "../src/tms/factory.js";
import { Ingestor } from "../src/workers/ingest.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
let seq = 0;
beforeAll(async () => {
  tms = new FakeTms(30);
  await tms.start();
});
afterAll(async () => {
  await tms.stop();
});

function setup(now: Date, max = 5) {
  const store = new MemoryStore();
  const key = `ingest-key-${seq++}`;
  const c = new TmsClient({ baseUrl: tms.baseUrl, apiKey: key, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 });
  const tmsFor = () => c;
  const orch = new Orchestrator({ store, tmsFor, now: () => now });
  const ing = new Ingestor({ store, orch, tmsFor, keys: [key], maxNewPerCycle: max, now: () => now });
  return { store, ing, key, c, tmsFor };
}

describe("NDR intake", () => {
  it("queues only a few new NDRs per cycle and never the same one twice", async () => {
    const { ing, store } = setup(new Date("2026-12-22T05:00:00Z"), 5);
    expect((await ing.poll()).enqueued).toBe(5);
    expect((await ing.poll()).enqueued).toBe(5);
    expect(Object.values(await store.inboxCounts()).reduce((a, b) => a + b, 0)).toBe(10);
  });

  it("starts a conversation per NDR and contacts the customer", async () => {
    const { ing, store } = setup(new Date("2026-12-22T05:00:00Z"), 3);
    await ing.poll();
    expect(await ing.drain()).toBe(3);
    const convs = await store.listConversations();
    expect(convs).toHaveLength(3);
    expect(convs.every((c) => c.source === "poller" && c.firstContactAt !== null && c.ndrId?.startsWith("NDR-"))).toBe(true);
    expect((await store.inboxCounts()).done).toBe(3);
    expect(await ing.drain()).toBe(0);
  });

  it("holds first contact until the sending window opens", async () => {
    const { ing, store } = setup(new Date("2026-12-21T20:30:00Z"), 2); // 02:00 IST
    await ing.poll();
    await ing.drain();
    const convs = await store.listConversations();
    expect(convs).toHaveLength(2);
    expect(convs.every((c) => c.firstContactAt === null && c.reminderDueAt?.toISOString() === "2026-12-22T01:30:00.000Z")).toBe(true);
  });

  it("leaves shipments alone that are already returned or opted out", async () => {
    const { ing, store, c } = setup(new Date("2026-12-22T05:00:00Z"), 30);
    await c.rto("AWB0020", "earlier", `seed-${seq++}`);
    await c.optOut("AWB0021", `seed-${seq++}`);
    await ing.poll();
    await ing.drain(30);
    const awbs = (await store.listConversations({ limit: 100 })).map((x) => x.awb);
    expect(awbs).not.toContain("AWB0020");
    expect(awbs).not.toContain("AWB0021");
    expect((await store.inboxCounts()).skipped).toBeGreaterThanOrEqual(2);
    // the customer who opted out at the TMS is suppressed here too
    const c21 = (await store.listConversations({ limit: 100 }))[0]!;
    expect(await store.isSuppressed(c21.phoneHash)).toBe(true); // shared test phone number
  });

  it("a worker that died after starting the conversation but before marking the NDR done does not cause a second conversation", async () => {
    const t0 = new Date("2026-12-22T05:00:00Z");
    const { ing, store, key, tmsFor } = setup(t0, 1);
    await ing.poll();
    const [row] = await store.claimNdrs(1, t0, 60_000);
    const orch = new Orchestrator({ store, tmsFor, now: () => t0 });
    await orch.start(row!.payload as never, key, { source: "poller", enforceWindow: true }); // ...and then the worker dies
    expect(await store.listConversations()).toHaveLength(1);
    const later = new Date(t0.getTime() + 5 * 60_000);
    const ing2 = new Ingestor({ store, orch: new Orchestrator({ store, tmsFor, now: () => later }), tmsFor, keys: [key], maxNewPerCycle: 1, now: () => later });
    expect(await ing2.drain()).toBe(0); // recognised as already started
    expect(await store.listConversations()).toHaveLength(1);
    expect((await store.inboxCounts()).done).toBe(1);
  });

  it("marks an NDR from an unknown TMS key as failed instead of retrying forever", async () => {
    const { ing, store } = setup(new Date("2026-12-22T05:00:00Z"), 1);
    await store.enqueueNdrs([{ ndrId: "X1", tmsKeyHash: keyHash("someone-else"), awb: "AWB0001", payload: {} }]);
    await ing.drain();
    expect((await store.inboxCounts()).failed).toBe(1);
  });
});

describe("leaving the database alone", () => {
  it("once everything is queued and drained, polling and draining make no queries until something new turns up", async () => {
    let now = new Date("2026-12-22T05:00:00Z");
    const store = new MemoryStore();
    const key = `ingest-key-${seq++}`;
    const c = new TmsClient({ baseUrl: tms.baseUrl, apiKey: key, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 });
    const orch = new Orchestrator({ store, tmsFor: () => c, now: () => now });
    const ing = new Ingestor({ store, orch, tmsFor: () => c, keys: [key], maxNewPerCycle: 100, now: () => now });
    await ing.poll();
    while (await ing.drain(50)) { /* until it is empty */ }
    now = new Date(now.getTime() + 10 * 60_000);
    const known = vi.spyOn(store, "knownNdrIds"), claim = vi.spyOn(store, "claimNdrs");
    for (let i = 0; i < 5; i++) { await ing.poll(); await ing.drain(); }
    expect(known).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();

    await c.createSandboxNdr({ reason_code: "CUSTOMER_NOT_REACHABLE" }, `quiet-${seq++}`);
    expect((await ing.poll()).enqueued).toBe(1);
    expect(await ing.drain()).toBe(1);
  });
});

describe("polling a long list", () => {
  it("finds a new NDR at the end at once, in a handful of requests, and still gets round to every old one", async () => {
    const long = new FakeTms(620); // 13 pages
    await long.start();
    try {
      const store = new MemoryStore();
      const key = "long-list-key";
      const c = new TmsClient({ baseUrl: long.baseUrl, apiKey: key, ratePerMin: 10_000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5 });
      const now = new Date("2026-12-22T05:00:00Z");
      const orch = new Orchestrator({ store, tmsFor: () => c, now: () => now });
      const ing = new Ingestor({ store, orch, tmsFor: () => c, keys: [key], maxNewPerCycle: 100, now: () => now });
      const seen = async () => Object.values(await store.inboxCounts()).reduce((a, b) => a + b, 0);
      for (let i = 0; i < 12 && (await seen()) < 620; i++) await ing.poll();
      expect(await seen()).toBe(620);

      await c.createSandboxNdr({ reason_code: "CUSTOMER_NOT_REACHABLE" }, "long-list-1");
      const list = vi.spyOn(c, "listNdr");
      expect((await ing.poll()).enqueued).toBe(1);
      expect(list.mock.calls.length).toBeLessThanOrEqual(5);
      list.mockClear();
      expect((await ing.poll()).enqueued).toBe(0);
      expect(list.mock.calls.length).toBeLessThanOrEqual(3);
    } finally {
      await long.stop();
    }
  });
});
