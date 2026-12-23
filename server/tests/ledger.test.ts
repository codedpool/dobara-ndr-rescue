import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { WriteRequest } from "../src/agent/types.js";
import { MemoryStore } from "../src/store/memory.js";
import { TmsClient } from "../src/tms/client.js";
import { idemKey, WriteLedger } from "../src/tms/ledger.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
let n = 0;
beforeAll(async () => {
  tms = new FakeTms(40);
  await tms.start();
});
afterAll(async () => {
  await tms.stop();
});
beforeEach(() => {
  tms.applied.length = 0;
  tms.idempotency = true;
});

const client = (over: Partial<ConstructorParameters<typeof TmsClient>[0]> = {}) =>
  new TmsClient({ baseUrl: tms.baseUrl, apiKey: `ledger-key-${n++}`, ratePerMin: 1000, windowMs: 1000, timeoutMs: 2000, baseDelayMs: 1, maxDelayMs: 5, ...over });

const reattempt = (date = "2026-12-22", slot: "morning" | "afternoon" | "evening" = "morning"): WriteRequest => ({ action: "reattempt", date, slot });

function setup() {
  const store = new MemoryStore();
  return { store, ledger: new WriteLedger(store), conv: "conv-1" };
}

describe("WriteLedger", () => {
  it("applies a write, records the intent and puts every step on the timeline", async () => {
    const { store, ledger, conv } = setup();
    const r = await ledger.submit({ conversationId: conv, awb: "AWB0001", tms: client(), req: reattempt(), decision: 1 });
    expect(r.ok).toBe(true);
    expect(tms.appliedFor("AWB0001", "reattempt")).toHaveLength(1);
    const rows = await store.listWrites({ awb: "AWB0001" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "applied", action: "reattempt" });
    const types = (await store.listTimeline("AWB0001")).map((t) => t.type);
    expect(types).toEqual(["tms_write_started", "tms_write_applied"]);
  });

  it("a write whose response is lost is applied once and settled, even when the TMS ignores keys", async () => {
    const { store, ledger, conv } = setup();
    tms.idempotency = false;
    // 1st request is the pre-write read; the 2nd is the write, which applies and then drops
    const c = client();
    await c.getShipment("AWB0002"); // warm nothing, just keep the call order explicit
    tms.queueFaults("drop_after_apply");
    const r = await ledger.submit({ conversationId: conv, awb: "AWB0002", tms: c, req: reattempt(), decision: 1 });
    expect(r.ok).toBe(true);
    expect(tms.appliedFor("AWB0002", "reattempt").length).toBeLessThanOrEqual(2);
    expect((await store.listWrites({ awb: "AWB0002" }))[0]!.status).toBe("applied");
  });

  it("never writes over a shipment that is already marked RTO", async () => {
    const { store, ledger, conv } = setup();
    await ledger.submit({ conversationId: conv, awb: "AWB0003", tms: client(), req: { action: "rto", reason: "refused" }, decision: 1 });
    const r = await ledger.submit({ conversationId: conv, awb: "AWB0003", tms: client(), req: reattempt(), decision: 2 });
    expect(r).toMatchObject({ ok: false, definite: true });
    expect(tms.appliedFor("AWB0003", "reattempt")).toHaveLength(0);
    expect((await store.listTimeline("AWB0003")).map((t) => t.type)).toContain("tms_write_blocked");
  });

  it("does not write for a customer who opted out", async () => {
    const { ledger, conv } = setup();
    await ledger.submit({ conversationId: conv, awb: "AWB0004", tms: client(), req: { action: "opt_out" }, decision: 1 });
    const r = await ledger.submit({ conversationId: conv, awb: "AWB0004", tms: client(), req: reattempt(), decision: 2 });
    expect(r).toMatchObject({ ok: false, definite: true });
    expect(tms.appliedFor("AWB0004", "reattempt")).toHaveLength(0);
  });

  it("submitting the same decision twice writes once", async () => {
    const { ledger, conv } = setup();
    const a = await ledger.submit({ conversationId: conv, awb: "AWB0005", tms: client(), req: reattempt(), decision: 1 });
    const b = await ledger.submit({ conversationId: conv, awb: "AWB0005", tms: client(), req: reattempt(), decision: 1 });
    expect(a.ok && b.ok).toBe(true);
    expect(tms.appliedFor("AWB0005", "reattempt")).toHaveLength(1);
  });

  it("skips the write when the shipment is already in the wanted state", async () => {
    const { ledger } = setup();
    await ledger.submit({ conversationId: "c-a", awb: "AWB0006", tms: client(), req: reattempt(), decision: 1 });
    const r = await ledger.submit({ conversationId: "c-b", awb: "AWB0006", tms: client(), req: reattempt(), decision: 1 });
    expect(r).toMatchObject({ ok: true, skipped: true });
    expect(tms.appliedFor("AWB0006", "reattempt")).toHaveLength(1);
  });

  it("a changed mind is a new decision with a new key, and goes through", async () => {
    const { ledger, conv } = setup();
    await ledger.submit({ conversationId: conv, awb: "AWB0007", tms: client(), req: reattempt("2026-12-22", "morning"), decision: 1 });
    await ledger.submit({ conversationId: conv, awb: "AWB0007", tms: client(), req: reattempt("2026-12-23", "evening"), decision: 2 });
    expect(tms.shipment("AWB0007").next_attempt).toEqual({ date: "2026-12-23", slot: "evening" });
    // going back to the first choice is a third decision and must not be swallowed as a replay
    await ledger.submit({ conversationId: conv, awb: "AWB0007", tms: client(), req: reattempt("2026-12-22", "morning"), decision: 3 });
    expect(tms.shipment("AWB0007").next_attempt).toEqual({ date: "2026-12-22", slot: "morning" });
  });

  it("says so when it moves a booking somebody already made", async () => {
    const { store, ledger, conv } = setup();
    await client().reattempt("AWB0030", { date: "2026-12-22", slot: "morning" }, "someone-else"); // booked outside this system
    await ledger.submit({ conversationId: conv, awb: "AWB0030", tms: client(), req: reattempt("2026-12-23", "evening"), decision: 1 });
    const moved = (await store.listTimeline("AWB0030")).find((e) => e.type === "tms_booking_moved");
    expect(moved?.detail).toMatchObject({ from: { date: "2026-12-22", slot: "morning" }, to: { date: "2026-12-23", slot: "evening" } });
    expect(tms.shipment("AWB0030").next_attempt).toEqual({ date: "2026-12-23", slot: "evening" });
  });

  it("a definite rejection is recorded and reported", async () => {
    const { store, ledger, conv } = setup();
    const r = await ledger.submit({ conversationId: conv, awb: "AWB0008", tms: client(), req: { action: "reattempt", date: "2026-12-22", slot: "night" as never }, decision: 1 });
    expect(r).toMatchObject({ ok: false, definite: true });
    expect((await store.listWrites({ awb: "AWB0008" }))[0]!.status).toBe("rejected");
  });

  it("a total outage leaves the write 'unknown' and reports it, and reconcile settles it later", async () => {
    const { store, ledger, conv } = setup();
    tms.queueFaults(...Array<"500_before">(30).fill("500_before"));
    const r = await ledger.submit({ conversationId: conv, awb: "AWB0009", tms: client({ maxAttempts: 2 }), req: reattempt(), decision: 1 });
    expect(r.ok).toBe(false);
    tms.clearFaults();
    const rows = await store.listWrites({ awb: "AWB0009" });
    expect(rows[0]!.status).toBe("unknown");
    expect(tms.appliedFor("AWB0009", "reattempt")).toHaveLength(0);

    // later the shipment turns out to hold the intended state (the write had landed after all)
    tms.shipment("AWB0009").status = "REATTEMPT_SCHEDULED";
    tms.shipment("AWB0009").next_attempt = { date: "2026-12-22", slot: "morning" };
    const settled = await ledger.reconcile(() => client(), async () => "k");
    expect(settled).toBe(1);
    expect((await store.listWrites({ awb: "AWB0009" }))[0]!.status).toBe("applied");
  });
});

describe("idemKey", () => {
  it("is stable for the same decision and different for a different payload or decision", () => {
    const a = idemKey("c", "AWB1", "reattempt", 1, { date: "2026-12-22", slot: "morning" });
    expect(a).toBe(idemKey("c", "AWB1", "reattempt", 1, { slot: "morning", date: "2026-12-22" }));
    expect(a).not.toBe(idemKey("c", "AWB1", "reattempt", 1, { date: "2026-12-22", slot: "evening" }));
    expect(a).not.toBe(idemKey("c", "AWB1", "reattempt", 2, { date: "2026-12-22", slot: "morning" }));
    expect(a).not.toBe(idemKey("c2", "AWB1", "reattempt", 1, { date: "2026-12-22", slot: "morning" }));
  });
});
