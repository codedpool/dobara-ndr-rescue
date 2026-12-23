import { describe, expect, it } from "vitest";
import { Priority, SlidingWindowLimiter } from "../src/tms/limiter.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("SlidingWindowLimiter", () => {
  it("never starts more than cap tasks inside any rolling window", async () => {
    const l = new SlidingWindowLimiter(3, 300, 10);
    const starts: number[] = [];
    await Promise.all(
      Array.from({ length: 10 }, () =>
        l.schedule(async () => {
          starts.push(Date.now());
        }),
      ),
    );
    starts.sort((a, b) => a - b);
    for (let i = 3; i < starts.length; i++) {
      expect(starts[i]! - starts[i - 3]!).toBeGreaterThanOrEqual(290);
    }
  });

  it("runs chat writes before background polling when the window is full", async () => {
    const l = new SlidingWindowLimiter(1, 200, 4);
    const order: string[] = [];
    const first = l.schedule(async () => void order.push("first"), Priority.poll);
    const poll = l.schedule(async () => void order.push("poll"), Priority.poll);
    const chat = l.schedule(async () => void order.push("chat"), Priority.chat);
    await Promise.all([first, poll, chat]);
    expect(order).toEqual(["first", "chat", "poll"]);
  });

  it("holds new work during a penalty pause", async () => {
    const l = new SlidingWindowLimiter(100, 1000, 4);
    l.penalize(250);
    const t0 = Date.now();
    await l.schedule(async () => undefined);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(240);
  });

  it("limits concurrency", async () => {
    const l = new SlidingWindowLimiter(100, 1000, 2);
    let running = 0;
    let peak = 0;
    await Promise.all(
      Array.from({ length: 6 }, () =>
        l.schedule(async () => {
          running++;
          peak = Math.max(peak, running);
          await sleep(20);
          running--;
        }),
      ),
    );
    expect(peak).toBe(2);
  });

  it("keeps slots free for customers however much background work is waiting", async () => {
    const l = new SlidingWindowLimiter(20, 800, 20); // 6 of 20 are kept for chats
    let background = 0;
    const polls = Array.from({ length: 30 }, (_, i) => l.schedule(async () => void background++, i % 2 ? Priority.poll : Priority.reconcile));
    await sleep(50);
    expect(background).toBe(14);
    const t0 = Date.now();
    await Promise.all(Array.from({ length: 6 }, () => l.schedule(async () => {}, Priority.chat)));
    expect(Date.now() - t0).toBeLessThan(200);
    await Promise.all(polls); // and the rest still runs once the window moves on
    expect(background).toBe(30);
  });
});
