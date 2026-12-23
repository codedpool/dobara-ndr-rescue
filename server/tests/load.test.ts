import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Orchestrator } from "../src/agent/orchestrator.js";
import { fastConfirm, heuristicUnderstand } from "../src/agent/understand.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import { Ingestor } from "../src/workers/ingest.js";
import { FakeTms, type Fault } from "./helpers/fakeTms.js";

const EVENTS = 2000;
const REPLIES = 300;
const NOW = new Date("2026-12-22T05:00:00Z"); // Tue 10:30 IST

/** Repeatable randomness, so a failure can be replayed. */
function dice(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

describe(`${EVENTS} failed deliveries through a TMS that fails one request in six`, { timeout: 90_000 }, () => {
  const tms = new FakeTms(EVENTS);
  beforeAll(() => tms.start());
  afterAll(() => tms.stop());

  it("every customer gets one conversation and one first message; every confirmed slot is booked once", async () => {
    const roll = dice(7);
    let faults = 0;
    tms.chaos = (method): Fault | undefined => {
      const r = roll();
      const f: Fault | undefined = r < 0.1 ? "500_before" : r < 0.13 ? "drop_before_apply" : r < 0.15 ? "500_after_apply" : r < 0.17 && method === "POST" ? "drop_after_apply" : undefined;
      if (f) faults++;
      return f;
    };
    const store = new MemoryStore();
    const client = new TmsClient({ baseUrl: tms.baseUrl, apiKey: "load-key", ratePerMin: 100_000, windowMs: 1000, timeoutMs: 5000, baseDelayMs: 1, maxDelayMs: 4 });
    const understand = (async (text: string, state: Parameters<typeof fastConfirm>[1]) => ({ understanding: fastConfirm(text, state) ?? heuristicUnderstand(text, { now: NOW }), usage: null, source: "rule" as const })) as never;
    const orch = new Orchestrator({ store, tmsFor: () => client, now: () => NOW, understand });
    const ing = new Ingestor({ store, orch, tmsFor: () => client, keys: ["load-key"], maxNewPerCycle: 700, now: () => NOW });

    // polls overlap with drains, as they do in the running service
    for (let round = 0; round < 60; round++) {
      await Promise.all([ing.poll().catch(() => undefined), ing.drain(100), ing.drain(100)]);
      const c = await store.inboxCounts();
      if ((c.done ?? 0) === EVENTS) break;
    }
    const convs = await store.listConversations({ limit: 5000 });
    expect(convs).toHaveLength(EVENTS);
    expect(new Set(convs.map((c) => c.awb)).size).toBe(EVENTS);
    expect(convs.every((c) => c.firstContactAt !== null)).toBe(true);

    // a crowd answers at the same time, some of them twice in a row
    const crowd = convs.slice(0, REPLIES);
    await Promise.all(crowd.map(async (c, i) => {
      await orch.handleMessage(c.id, "tomorrow evening");
      await Promise.all([orch.handleMessage(c.id, "yes"), ...(i % 5 === 0 ? [orch.handleMessage(c.id, "yes")] : [])]);
    }));
    await orch.reconcile();

    let booked = 0;
    for (const c of crowd) {
      const now = (await store.getConversation(c.id))!;
      const ship = tms.shipment(c.awb);
      if (now.status === "resolved") {
        booked++;
        expect(ship.next_attempt).toEqual({ date: "2026-12-23", slot: "evening" });
      } else expect(now.needsHuman).toBe(true); // never lost: a person has it
      expect(tms.appliedFor(c.awb, "reattempt").length).toBeLessThanOrEqual(1);
      expect((await store.listMessages(c.id)).filter((m) => m.meta.kind === "opener")).toHaveLength(1);
    }
    expect(booked / REPLIES).toBeGreaterThan(0.98);
    expect(faults).toBeGreaterThan(300);
    console.log(`load: ${EVENTS} conversations, ${tms.requestCount} TMS requests, ${faults} faults, ${booked}/${REPLIES} booked`);
  });
});
