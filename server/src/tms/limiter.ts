/**
 * Sliding-window rate limiter with priority lanes.
 *
 * At most `cap` tasks start in any rolling `windowMs`, and at most
 * `maxConcurrent` run at once. Lower priority number runs first
 * (0 = live chat writes, 1 = reconciler, 2 = background polling).
 *
 * Going first in the queue is not enough: if background work has already used the whole window, a customer waits up
 * to a minute for a slot. So `reserve` starts in every window are kept for lane 0 and nothing else can take them.
 */
export const Priority = { chat: 0, reconcile: 1, poll: 2 } as const;

type Job = {
  priority: number;
  seq: number;
  run: () => Promise<unknown>;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
};

export class SlidingWindowLimiter {
  private stamps: { at: number; background: boolean }[] = [];
  private queue: Job[] = [];
  private seq = 0;
  private inflight = 0;
  private pausedUntil = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly cap: number,
    private readonly windowMs = 60_000,
    private readonly maxConcurrent = 4,
    private readonly now: () => number = () => Date.now(),
    private readonly reserve = cap >= 10 ? Math.ceil(cap * 0.3) : 0,
  ) {
    if (cap < 1) throw new Error("cap must be >= 1");
  }

  schedule<T>(fn: () => Promise<T>, priority: number = Priority.poll): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ priority, seq: this.seq++, run: fn, resolve: resolve as (v: unknown) => void, reject });
      this.pump();
    });
  }

  /** Stop starting new requests for `ms` (used after a 429 Retry-After). */
  penalize(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, this.now() + ms);
  }

  get pending(): number {
    return this.queue.length;
  }

  private pump = (): void => {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const t = this.now();
    this.stamps = this.stamps.filter((s) => s.at > t - this.windowMs);
    const backgroundFull = () => this.stamps.filter((s) => s.background).length >= this.cap - this.reserve;

    while (this.queue.length && t >= this.pausedUntil && this.stamps.length < this.cap && this.inflight < this.maxConcurrent) {
      let best = 0;
      for (let i = 1; i < this.queue.length; i++) {
        const a = this.queue[i]!;
        const b = this.queue[best]!;
        if (a.priority < b.priority || (a.priority === b.priority && a.seq < b.seq)) best = i;
      }
      const background = this.queue[best]!.priority > Priority.chat;
      if (background && backgroundFull()) break; // the best job is background, so no chat job is waiting
      const job = this.queue.splice(best, 1)[0]!;
      this.stamps.push({ at: t, background });
      this.inflight++;
      job
        .run()
        .then(job.resolve, job.reject)
        .finally(() => {
          this.inflight--;
          this.pump();
        });
    }

    if (this.queue.length && this.inflight < this.maxConcurrent) {
      let wait = Math.max(this.pausedUntil - t, 0);
      if (this.stamps.length >= this.cap) wait = Math.max(wait, this.stamps[0]!.at + this.windowMs - t);
      else if (backgroundFull()) wait = Math.max(wait, this.stamps.find((s) => s.background)!.at + this.windowMs - t);
      this.timer = setTimeout(this.pump, Math.max(wait, 1));
    }
  };
}

/** One limiter per API key, so tenants never share a budget. */
const registry = new Map<string, SlidingWindowLimiter>();

export function limiterFor(apiKey: string, cap: number, windowMs = 60_000): SlidingWindowLimiter {
  let l = registry.get(apiKey);
  if (!l) {
    l = new SlidingWindowLimiter(cap, windowMs);
    registry.set(apiKey, l);
  }
  return l;
}
