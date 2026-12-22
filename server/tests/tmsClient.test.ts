import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TmsClient, TmsRejectedError, TmsUnavailableError, type TmsEvent } from "../src/tms/client.js";
import { Priority } from "../src/tms/limiter.js";
import { verifiers } from "../src/tms/verify.js";
import { FakeTms } from "./helpers/fakeTms.js";

let tms: FakeTms;
let n = 0;

beforeAll(async () => {
  tms = new FakeTms(120);
  await tms.start();
});
afterAll(async () => {
  await tms.stop();
});
beforeEach(() => {
  tms.applied.length = 0;
  tms.requestTimes.length = 0;
  tms.idempotency = true;
});

function client(over: Partial<ConstructorParameters<typeof TmsClient>[0]> = {}, events?: TmsEvent[]) {
  return new TmsClient({
    baseUrl: tms.baseUrl,
    apiKey: `test-key-${n++}`, // fresh limiter per test
    ratePerMin: 1000,
    windowMs: 1000,
    timeoutMs: 2000,
    baseDelayMs: 1,
    maxDelayMs: 5,
    onEvent: events ? (e) => events.push(e) : undefined,
    ...over,
  });
}

const slot = { date: "2026-12-22", slot: "morning" as const };

describe("reads", () => {
  it("retries transient 500s and still returns the shipment", async () => {
    tms.queueFaults("500_before", "500_before");
    const s = await client().getShipment("AWB0001");
    expect(s.awb).toBe("AWB0001");
  });

  it("does not retry a definite 4xx", async () => {
    const before = tms.requestCount;
    await expect(client().getShipment("NOPE")).rejects.toBeInstanceOf(TmsRejectedError);
    expect(tms.requestCount - before).toBe(1);
  });
});

describe("idempotent writes when the response is lost", () => {
  it("connection dropped after the write applied: retry replays, one reschedule", async () => {
    tms.queueFaults("drop_after_apply");
    const events: TmsEvent[] = [];
    const out = await client({}, events).reattempt("AWB0002", slot, "key-drop-1");
    expect(out.replay).toBe(true);
    expect(tms.appliedFor("AWB0002", "reattempt")).toHaveLength(1);
    expect(tms.shipment("AWB0002").timeline.filter((t) => t.event === "REATTEMPT_SCHEDULED")).toHaveLength(1);
    expect(events.some((e) => e.type === "retry")).toBe(true);
  });

  it("500 after the write applied: retry replays, one reschedule", async () => {
    tms.queueFaults("500_after_apply", "500_after_apply");
    await client().reattempt("AWB0003", slot, "key-500-1");
    expect(tms.appliedFor("AWB0003", "reattempt")).toHaveLength(1);
  });

  it("gives up as ambiguous after repeated lost responses, still applied only once", async () => {
    tms.queueFaults("drop_after_apply", "drop_after_apply", "drop_after_apply");
    const err = await client({ maxAttempts: 3 })
      .reattempt("AWB0004", slot, "key-amb-1")
      .catch((e) => e);
    expect(err).toBeInstanceOf(TmsUnavailableError);
    expect((err as TmsUnavailableError).ambiguous).toBe(true);
    expect(tms.appliedFor("AWB0004", "reattempt")).toHaveLength(1);
  });

  it("a failure before the server applied anything is retried and applied once", async () => {
    tms.queueFaults("drop_before_apply", "500_before");
    await client().reattempt("AWB0005", slot, "key-pre-1");
    expect(tms.appliedFor("AWB0005", "reattempt")).toHaveLength(1);
  });

  it("a TMS that ignores keys would double-book on a blind retry (why we verify)", async () => {
    tms.idempotency = false;
    tms.queueFaults("drop_after_apply");
    await client().reattempt("AWB0006", slot, "key-ignored-1");
    expect(tms.appliedFor("AWB0006", "reattempt")).toHaveLength(2);
  });

  it("reads the shipment back before retrying, so even a TMS that ignores keys is written once", async () => {
    tms.idempotency = false;
    tms.queueFaults("drop_after_apply");
    const events: TmsEvent[] = [];
    const out = await client({}, events).reattempt("AWB0013", slot, "key-verify-1", Priority.chat, verifiers.reattempt(slot));
    expect(out.verified).toBe(true);
    expect(out.result.status).toBe("REATTEMPT_SCHEDULED");
    expect(tms.appliedFor("AWB0013", "reattempt")).toHaveLength(1);
    expect(tms.shipment("AWB0013").timeline.filter((t) => t.event === "REATTEMPT_SCHEDULED")).toHaveLength(1);
  });

  it("verification also settles a 500 that came after the write applied", async () => {
    tms.idempotency = false;
    tms.queueFaults("500_after_apply");
    const out = await client().rto("AWB0014", "refused", "key-verify-2", Priority.chat, verifiers.rto());
    expect(out.verified).toBe(true);
    expect(tms.appliedFor("AWB0014", "rto")).toHaveLength(1);
  });

  it("if the write really did not land, verification says so and the retry goes through once", async () => {
    tms.idempotency = false;
    tms.queueFaults("drop_before_apply");
    const out = await client().reattempt("AWB0015", slot, "key-verify-3", Priority.chat, verifiers.reattempt(slot));
    expect(out.verified).toBe(false);
    expect(tms.appliedFor("AWB0015", "reattempt")).toHaveLength(1);
  });

  it("refuses to send a write without a key", async () => {
    await expect(client().reattempt("AWB0007", slot, "")).rejects.toThrow(/idempotency key/);
  });

  it("surfaces a definite validation error without retrying", async () => {
    const before = tms.requestCount;
    const bad = { date: "2026-12-22", slot: "night" as unknown as "morning" };
    await expect(client().reattempt("AWB0008", bad, "key-bad-1")).rejects.toMatchObject({ status: 422, code: "BAD_SLOT" });
    expect(tms.requestCount - before).toBe(1);
    expect(tms.appliedFor("AWB0008")).toHaveLength(0);
  });
});

describe("rate limits", () => {
  it("honours Retry-After on 429 and then succeeds", async () => {
    tms.queueFaults({ status: 429, retryAfter: "1" });
    const events: TmsEvent[] = [];
    const t0 = Date.now();
    await client({}, events).getPincode("400013");
    expect(Date.now() - t0).toBeGreaterThanOrEqual(950);
    expect(events.find((e) => e.type === "retry")).toMatchObject({ delayMs: 1000 });
  });

  it("keeps the request rate under the cap on the wire", async () => {
    const c = client({ ratePerMin: 5, windowMs: 500 });
    await Promise.all(Array.from({ length: 12 }, (_, i) => c.getShipment(`AWB${String(i).padStart(4, "0")}`)));
    const t = [...tms.requestTimes].sort((a, b) => a - b);
    // Stamped on arrival at the fake server, so event-loop delay while the whole suite runs in parallel can squeeze
    // two arrivals by tens of ms. Against the real 60 s window (and our 26-of-30 cap) that is noise; 10% is the bar.
    for (let i = 5; i < t.length; i++) expect(t[i]! - t[i - 5]!).toBeGreaterThanOrEqual(450);
  });

  it("serves chat writes ahead of queued background polling", async () => {
    const c = client({ ratePerMin: 1, windowMs: 300 });
    const order: string[] = [];
    const first = c.getShipment("AWB0010", Priority.poll).then(() => order.push("first"));
    const poll = c.getShipment("AWB0011", Priority.poll).then(() => order.push("poll"));
    const chat = c.reattempt("AWB0012", slot, "key-prio-1", Priority.chat).then(() => order.push("chat"));
    await Promise.all([first, poll, chat]);
    expect(order).toEqual(["first", "chat", "poll"]);
  });
});

describe("pagination", () => {
  it("walks every page and returns each event once", async () => {
    const seen: string[] = [];
    for await (const p of client().iterateNdr({ perPage: 50 })) seen.push(...p.items.map((i) => i.awb));
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
  });

  it("survives server errors in the middle of a run", async () => {
    tms.queueFaults("500_before", "drop_before_apply");
    const seen: string[] = [];
    for await (const p of client().iterateNdr({ perPage: 40 })) seen.push(...p.items.map((i) => i.awb));
    expect(new Set(seen).size).toBe(120);
  });

  it("can resume from a later page", async () => {
    const seen: string[] = [];
    for await (const p of client().iterateNdr({ perPage: 50, startPage: 3 })) seen.push(...p.items.map((i) => i.awb));
    expect(seen).toHaveLength(20);
  });
});

describe("deadline", () => {
  it("stops retrying at the deadline instead of using every attempt", async () => {
    const c = client({ baseDelayMs: 400, maxDelayMs: 2000, maxAttempts: 10, random: () => 1 }).withDeadline(Date.now() + 500);
    tms.queueFaults(...Array.from({ length: 20 }, () => "500_before" as const));
    const t0 = Date.now();
    await expect(c.getShipment("AWB0001")).rejects.toBeInstanceOf(TmsUnavailableError);
    expect(Date.now() - t0).toBeLessThan(900);
    tms.clearFaults();
  });

  it("a write still waiting for the rate limiter at the deadline is never sent, not even later", async () => {
    const base = client({ ratePerMin: 1, windowMs: 1000 });
    await base.getShipment("AWB0002"); // uses the only slot in this window
    const before = tms.appliedFor("AWB0002").length;
    const late = base.withDeadline(Date.now() + 200);
    const t0 = Date.now();
    const err = await late.reattempt("AWB0002", slot, "deadline-key-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TmsUnavailableError);
    expect((err as TmsUnavailableError).ambiguous).toBe(false); // nothing was sent
    expect(Date.now() - t0).toBeLessThan(600);
    await new Promise((r) => setTimeout(r, 1300)); // the queued slot comes up: it must still not be sent
    expect(tms.appliedFor("AWB0002").length).toBe(before);
  });

  it("without a deadline nothing changes", async () => {
    const c = client();
    tms.queueFaults("500_before", "500_before");
    await expect(c.getShipment("AWB0003")).resolves.toMatchObject({ awb: "AWB0003" });
  });
});
