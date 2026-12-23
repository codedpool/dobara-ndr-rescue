import type { z } from "zod";
import { limiterFor, Priority, type SlidingWindowLimiter } from "./limiter.js";
import {
  ndrEventSchema,
  ndrPageSchema,
  pincodeSchema,
  shipmentSchema,
  writeResultSchema,
  type NdrEvent,
  type NdrPage,
  type PincodeInfo,
  type Shipment,
  type Slot,
  type WriteResult,
} from "./types.js";

/** The TMS answered with a definite 4xx: nothing was applied. */
export class TmsRejectedError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "TmsRejectedError";
  }
}

/** Gave up after retries. For writes `ambiguous` means a try may have been applied. */
export class TmsUnavailableError extends Error {
  constructor(
    message: string,
    readonly ambiguous: boolean,
    readonly lastStatus: number | null,
  ) {
    super(message);
    this.name = "TmsUnavailableError";
  }
}

export type TmsEvent =
  | { type: "retry"; method: string; path: string; attempt: number; reason: string; delayMs: number }
  | { type: "replay"; method: string; path: string }
  | { type: "response"; method: string; path: string; status: number; attempts: number };

export interface TmsClientOptions {
  baseUrl: string;
  apiKey: string;
  ratePerMin?: number;
  windowMs?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  limiter?: SlidingWindowLimiter;
  onEvent?: (e: TmsEvent) => void;
  /** Epoch ms. Past it the client stops retrying, and a request still waiting for the rate limiter is never sent. */
  deadline?: number;
  nowMs?: () => number;
}

/** Thrown inside the limiter when a queued request's turn comes after the deadline: nothing was sent. */
class DeadlineError extends Error {
  constructor() {
    super("turn deadline reached");
    this.name = "DeadlineError";
  }
}

interface RequestOptions {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  idemKey?: string;
  priority?: number;
  /** For writes: called before a retry that follows an ambiguous failure. Non-null means "already applied". */
  verify?: () => Promise<unknown | null>;
}

export interface WriteOutcome {
  result: WriteResult;
  /** True when the TMS said it replayed an earlier identical write. */
  replay: boolean;
  /** True when a lost response was resolved by reading the shipment back instead of re-sending. */
  verified: boolean;
}

/** Decides from a fresh read of the shipment whether the intended write already took effect. */
export type Verifier = (shipment: Shipment) => boolean;

export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const secs = Number(value);
  const ms = Number.isFinite(secs) ? secs * 1000 : Date.parse(value) - now;
  if (!Number.isFinite(ms)) return null;
  return Math.min(Math.max(ms, 0), 60_000);
}

export class TmsClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly limiter: SlidingWindowLimiter;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly onEvent?: (e: TmsEvent) => void;
  private readonly opts: TmsClientOptions;
  private readonly deadline: number | undefined;
  private readonly nowMs: () => number;

  constructor(opts: TmsClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.limiter = opts.limiter ?? limiterFor(opts.apiKey, opts.ratePerMin ?? 26, opts.windowMs ?? 60_000);
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.maxAttempts = opts.maxAttempts ?? 5;
    this.baseDelayMs = opts.baseDelayMs ?? 250;
    this.maxDelayMs = opts.maxDelayMs ?? 8_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.random = opts.random ?? Math.random;
    this.onEvent = opts.onEvent;
    this.deadline = opts.deadline;
    this.nowMs = opts.nowMs ?? Date.now;
    this.opts = { ...opts, limiter: this.limiter };
  }

  /** Same client and limiter, bounded by a deadline (epoch ms) for everything it does. */
  withDeadline(deadline: number): TmsClient {
    return new TmsClient({ ...this.opts, deadline });
  }

  private remaining(): number {
    return this.deadline === undefined ? Infinity : this.deadline - this.nowMs();
  }

  /** Run one attempt through the limiter, but stop waiting for a slot once the deadline passes. */
  private scheduled(o: RequestOptions): Promise<{ status: number; text: string; headers: Headers }> {
    let started = false;
    const run = this.limiter.schedule(async () => {
      if (this.remaining() <= 0) throw new DeadlineError(); // our caller has given up: do not send
      started = true;
      return this.once(o);
    }, o.priority ?? Priority.poll);
    if (this.deadline === undefined) return run;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        if (!started) reject(new DeadlineError()); // still queued; when its turn comes it will not be sent
      }, Math.max(0, this.remaining()));
      run.then(
        (v) => { clearTimeout(t); resolve(v); },
        (e) => { clearTimeout(t); reject(e); },
      );
    });
  }

  /** Same client and the same shared limiter, with a per-call event listener. */
  withEvents(onEvent: (e: TmsEvent) => void): TmsClient {
    return new TmsClient({ ...this.opts, onEvent });
  }

  // ---- reads -------------------------------------------------------------

  async listNdr(
    p: { status?: "open" | "closed"; page?: number; perPage?: number; awb?: string; priority?: number } = {},
  ): Promise<NdrPage> {
    const q = new URLSearchParams({
      status: p.status ?? "open",
      page: String(p.page ?? 1),
      per_page: String(p.perPage ?? 50),
    });
    if (p.awb) q.set("awb", p.awb);
    const { data } = await this.request(ndrPageSchema, {
      method: "GET",
      path: `/v1/ndr?${q}`,
      priority: p.priority ?? Priority.poll,
    });
    return data;
  }

  /** Walks every page; safe to resume from `startPage`. */
  async *iterateNdr(
    p: { status?: "open" | "closed"; perPage?: number; startPage?: number; priority?: number } = {},
  ): AsyncGenerator<{ page: number; items: NdrEvent[]; nextPage: number | null }> {
    let page = p.startPage ?? 1;
    const seen = new Set<number>();
    while (true) {
      if (seen.has(page)) return; // guard against a server that keeps returning the same cursor
      seen.add(page);
      const res = await this.listNdr({ status: p.status, page, perPage: p.perPage, priority: p.priority });
      const next = toPageNumber(res.next_page);
      yield { page, items: res.data, nextPage: next };
      if (next === null || res.data.length === 0) return;
      page = next;
    }
  }

  async getShipment(awb: string, priority: number = Priority.reconcile): Promise<Shipment> {
    const { data } = await this.request(shipmentSchema, {
      method: "GET",
      path: `/v1/shipments/${encodeURIComponent(awb)}`,
      priority,
    });
    return data;
  }

  async getPincode(pincode: string, priority: number = Priority.chat): Promise<PincodeInfo> {
    const { data } = await this.request(pincodeSchema, {
      method: "GET",
      path: `/v1/pincodes/${encodeURIComponent(pincode)}`,
      priority,
    });
    return data;
  }

  /**
   * Sandbox only: create a fresh NDR (copies the sandbox's seed shipment). Used by the public demo.
   * Carries an Idempotency-Key so a retried create does not make a second NDR if the sandbox honours it.
   */
  async createSandboxNdr(body: { reason_code: string; language?: string; customer_name?: string }, idemKey: string): Promise<NdrEvent> {
    const { data } = await this.request(ndrEventSchema, { method: "POST", path: "/v1/sandbox/ndr", body, idemKey, priority: Priority.chat });
    return data;
  }

  // ---- writes (always carry an Idempotency-Key) ---------------------------

  reattempt(awb: string, body: { date: string; slot: Slot; note?: string }, idemKey: string, priority: number = Priority.chat, verify?: Verifier) {
    return this.write(awb, "reattempt", body, idemKey, priority, verify);
  }

  address(
    awb: string,
    body: { line1: string; landmark: string; city: string; pincode: string },
    idemKey: string,
    priority: number = Priority.chat,
    verify?: Verifier,
  ) {
    return this.write(awb, "address", body, idemKey, priority, verify);
  }

  paymentMode(awb: string, idemKey: string, priority: number = Priority.chat, verify?: Verifier) {
    return this.write(awb, "payment-mode", { mode: "prepaid" }, idemKey, priority, verify);
  }

  rto(awb: string, reason: string, idemKey: string, priority: number = Priority.chat, verify?: Verifier) {
    return this.write(awb, "rto", { reason }, idemKey, priority, verify);
  }

  optOut(awb: string, idemKey: string, priority: number = Priority.chat, verify?: Verifier) {
    return this.write(awb, "opt-out", {}, idemKey, priority, verify);
  }

  private async write(awb: string, action: string, body: unknown, idemKey: string, priority: number, verify?: Verifier): Promise<WriteOutcome> {
    if (!idemKey) throw new Error("writes need an idempotency key");
    const verifyFn = verify
      ? async () => {
          const s = await this.getShipment(awb, priority);
          return verify(s) ? shipmentAsResult(s) : null;
        }
      : undefined;
    const { data, replay, verified } = await this.request(writeResultSchema, {
      method: "POST",
      path: `/v1/shipments/${encodeURIComponent(awb)}/${action}`,
      body,
      idemKey,
      priority,
      verify: verifyFn,
    });
    return { result: data, replay, verified };
  }

  // ---- transport ---------------------------------------------------------

  private async request<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, o: RequestOptions): Promise<{ data: T; replay: boolean; verified: boolean }> {
    const isWrite = o.method !== "GET";
    let ambiguous = false;
    let lastStatus: number | null = null;
    let lastReason = "unknown";

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      if (this.remaining() <= 0) {
        lastReason = "turn deadline reached";
        break;
      }
      let res: { status: number; text: string; headers: Headers };
      try {
        res = await this.scheduled(o);
      } catch (e) {
        if (e instanceof DeadlineError) {
          lastReason = e.message; // never sent: nothing new is ambiguous
          break;
        }
        // network error or timeout: for a write the request may still have landed
        if (isWrite) ambiguous = true;
        lastReason = e instanceof Error ? e.message : String(e);
        lastStatus = null;
        if (attempt === this.maxAttempts) break;
        await this.backoff(o, attempt, lastReason);
        const seen = await this.checkApplied(o, ambiguous);
        if (seen) return { data: schema.parse(seen), replay: false, verified: true };
        continue;
      }

      lastStatus = res.status;
      if (res.status >= 200 && res.status < 300) {
        const replay = res.headers.get("idempotent-replay") === "true";
        if (replay) this.onEvent?.({ type: "replay", method: o.method, path: o.path });
        this.onEvent?.({ type: "response", method: o.method, path: o.path, status: res.status, attempts: attempt });
        return { data: schema.parse(safeJson(res.text)), replay, verified: false };
      }

      if (res.status === 429) {
        lastReason = "rate limited (429)";
        const wait = parseRetryAfter(res.headers.get("retry-after")) ?? this.delayFor(attempt);
        this.limiter.penalize(wait);
        this.onEvent?.({ type: "retry", method: o.method, path: o.path, attempt, reason: lastReason, delayMs: wait });
        if (attempt === this.maxAttempts) break;
        continue; // the limiter holds the next attempt until the pause is over
      }

      if (res.status >= 500) {
        if (isWrite) ambiguous = true;
        lastReason = `server error ${res.status}`;
        if (attempt === this.maxAttempts) break;
        await this.backoff(o, attempt, lastReason);
        const seen = await this.checkApplied(o, ambiguous);
        if (seen) return { data: schema.parse(seen), replay: false, verified: true };
        continue;
      }

      const err = errorBody(res.text);
      throw new TmsRejectedError(err.message ?? `HTTP ${res.status}`, res.status, err.code);
    }

    throw new TmsUnavailableError(
      `${o.method} ${o.path} gave up (${lastReason})`,
      isWrite && ambiguous,
      lastStatus,
    );
  }

  /** After an ambiguous write failure, look before re-sending: did it already land? */
  private async checkApplied(o: RequestOptions, ambiguous: boolean): Promise<unknown | null> {
    if (!ambiguous || !o.verify) return null;
    try {
      const hit = await o.verify();
      if (hit) this.onEvent?.({ type: "replay", method: o.method, path: o.path });
      return hit;
    } catch {
      return null; // cannot tell: fall back to retrying with the same idempotency key
    }
  }

  private async once(o: RequestOptions): Promise<{ status: number; text: string; headers: Headers }> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.apiKey}` };
    if (o.body !== undefined) headers["content-type"] = "application/json";
    if (o.idemKey) headers["idempotency-key"] = o.idemKey;
    const res = await this.fetchImpl(this.baseUrl + o.path, {
      method: o.method,
      headers,
      body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
      signal: AbortSignal.timeout(Math.max(1, Math.min(this.timeoutMs, this.remaining()))),
    });
    return { status: res.status, text: await res.text(), headers: res.headers };
  }

  /** Full jitter: uniform in [0, min(cap, base * 2^(attempt-1))]. */
  private delayFor(attempt: number): number {
    const ceiling = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (attempt - 1));
    return Math.floor(this.random() * ceiling);
  }

  private async backoff(o: RequestOptions, attempt: number, reason: string): Promise<void> {
    const delayMs = Math.min(this.delayFor(attempt), Math.max(0, this.remaining()));
    this.onEvent?.({ type: "retry", method: o.method, path: o.path, attempt, reason, delayMs });
    await this.sleep(delayMs);
  }
}

function shipmentAsResult(s: Shipment): Record<string, unknown> {
  return {
    awb: s.awb,
    status: s.status,
    next_attempt: s.next_attempt ?? null,
    address: s.address,
    payment_mode: s.payment_mode,
    payment_link: (s as { payment_link?: string | null }).payment_link ?? null,
    opted_out: s.opted_out,
  };
}

export function toPageNumber(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  const direct = Number(v);
  if (Number.isFinite(direct)) return direct;
  const m = /[?&]page=(\d+)/.exec(v);
  return m ? Number(m[1]) : null;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorBody(text: string): { code?: string; message?: string } {
  const j = safeJson(text) as { error?: { code?: string; message?: string } } | undefined;
  return { code: j?.error?.code, message: j?.error?.message };
}
