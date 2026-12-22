/**
 * Fixed-window counters kept in memory (one server instance). Enough to stop one visitor from
 * spending the TMS quota or the model budget through the public chat and demo endpoints.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Counts one hit. Returns 0 when allowed, otherwise the seconds until the window resets. */
  take(key: string, limit: number, windowMs: number): number {
    const t = this.now();
    let w = this.hits.get(key);
    if (!w || w.resetAt <= t) {
      w = { count: 0, resetAt: t + windowMs };
      this.hits.set(key, w);
    }
    if (w.count >= limit) return Math.max(1, Math.ceil((w.resetAt - t) / 1000));
    w.count++;
    if (this.hits.size > 10_000) this.sweep(t);
    return 0;
  }

  private sweep(t: number) {
    for (const [k, w] of this.hits) if (w.resetAt <= t) this.hits.delete(k);
  }
}
