import http from "node:http";
import type { AddressInfo } from "node:net";

export type Fault =
  | "ok" // let this request through untouched (to aim a later fault at a specific call)
  | "500_before" // fail without applying
  | "500_after_apply" // apply, then answer 500
  | "drop_after_apply" // apply, then kill the connection (response lost)
  | "drop_before_apply"
  | "hang_before" // never answer, nothing applied
  | "hang_after_apply" // apply, then never answer
  | { status: 429; retryAfter: string };

export interface AppliedWrite {
  awb: string;
  action: string;
  body: Record<string, unknown>;
  key: string | null;
}

interface Ship {
  awb: string;
  status: string;
  next_attempt: { date: string; slot: string } | null;
  address: { line1: string; city: string; pincode: string; landmark?: string };
  payment_mode: string;
  payment_link: string | null;
  opted_out: boolean;
  timeline: { at: string; event: string; detail: string }[];
}

/** In-memory stand-in for the sandbox TMS, with scripted failures. */
export class FakeTms {
  server!: http.Server;
  baseUrl = "";
  readonly applied: AppliedWrite[] = [];
  readonly requestTimes: number[] = [];
  requestCount = 0;
  idempotency = true;
  /** Pincodes that are well-formed but outside the courier's network. */
  readonly unserviceable = new Set<string>();
  /** Faults drawn per request, for load tests. A queued fault goes first. */
  chaos: ((method: string) => Fault | undefined) | null = null;
  /** Called when a request is left hanging, so a test can act at that exact moment. */
  onHang: (() => void) | null = null;
  private faults: Fault[] = [];
  private keyStore = new Map<string, unknown>();
  private ships = new Map<string, Ship>();
  /** NDR fields for shipments made through POST /v1/sandbox/ndr. */
  private ndrMeta = new Map<string, Record<string, unknown>>();
  sandboxCreated = 0;
  private total: number;

  constructor(totalNdr = 120) {
    this.total = totalNdr;
    for (let i = 0; i < totalNdr; i++) {
      const awb = `AWB${String(i).padStart(4, "0")}`;
      this.ships.set(awb, {
        awb,
        status: "NDR",
        next_attempt: null,
        address: { line1: `${i}, Test Road`, city: "Mumbai", pincode: "400013" },
        payment_mode: "COD",
        payment_link: null,
        opted_out: false,
        timeline: [{ at: new Date().toISOString(), event: "DELIVERY_FAILED", detail: "CUSTOMER_NOT_REACHABLE" }],
      });
    }
  }

  queueFaults(...f: Fault[]) {
    this.faults.push(...f);
  }

  clearFaults() {
    this.faults = [];
  }

  appliedFor(awb: string, action?: string) {
    return this.applied.filter((w) => w.awb === awb && (!action || w.action === action));
  }

  shipment(awb: string) {
    return this.ships.get(awb)!;
  }

  async start() {
    this.server = http.createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    this.baseUrl = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this.baseUrl;
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise<void>((r) => this.server.close(() => r()));
  }

  private send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    this.requestCount++;
    this.requestTimes.push(Date.now());
    const url = new URL(req.url ?? "/", "http://x");
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    // hangs are aimed at the next write; everything else hits whatever request comes next
    const aimed = this.faults[0] === "hang_before" || this.faults[0] === "hang_after_apply";
    const fault = aimed && req.method === "GET" ? undefined : this.faults.shift() ?? this.chaos?.(req.method ?? "GET");

    if (fault && typeof fault === "object") {
      return this.send(res, 429, { error: { code: "RATE_LIMITED", message: "slow down" } }, { "retry-after": fault.retryAfter });
    }
    if (fault === "500_before") return this.send(res, 500, { error: { code: "INTERNAL", message: "boom" } });
    if (fault === "drop_before_apply") return void req.socket.destroy();
    if (fault === "hang_before") return void this.onHang?.();

    const key = (req.headers["idempotency-key"] as string | undefined) ?? null;
    const [, , resource, awb, action] = url.pathname.split("/"); // /v1/<resource>/<awb>/<action>

    // idempotent replay
    if (req.method === "POST" && key && this.idempotency && this.keyStore.has(key)) {
      const out = this.keyStore.get(key);
      if (fault === "drop_after_apply" || fault === "500_after_apply") {
        return fault === "500_after_apply" ? this.send(res, 500, { error: { code: "INTERNAL", message: "boom" } }) : void req.socket.destroy();
      }
      return this.send(res, 200, out, { "idempotent-replay": "true" });
    }

    let status = 200;
    let out: unknown;

    if (req.method === "GET" && resource === "ndr") {
      const page = Number(url.searchParams.get("page") ?? 1);
      const perPage = Math.min(50, Number(url.searchParams.get("per_page") ?? 50)); // the real one never returns more than 50
      const wantAwb = url.searchParams.get("awb");
      const all = [...this.ships.values()].filter((s) => !wantAwb || s.awb === wantAwb);
      const slice = all.slice((page - 1) * perPage, page * perPage).map((s) => ({
        ndr_id: `NDR-${s.awb}`,
        awb: s.awb,
        brand: "TestBrand",
        reason_code: "CUSTOMER_NOT_REACHABLE",
        courier_remark: "Phone switched off, no answer at door",
        attempt_no: 1,
        attempted_at: new Date().toISOString(),
        payment_mode: "COD",
        cod_amount: 499,
        customer: { name: "Test Customer", phone: "9876543210", preferred_language: null },
        address: s.address,
        items: [{ sku: "S1", name: "Thing", qty: 1 }],
        ...this.ndrMeta.get(s.awb),
      }));
      out = { data: slice, page, per_page: perPage, total: all.length, next_page: page * perPage < all.length ? page + 1 : null };
    } else if (req.method === "POST" && resource === "sandbox" && awb === "ndr") {
      const n = this.sandboxCreated++;
      const newAwb = `SBX${String(n).padStart(5, "0")}`;
      this.ships.set(newAwb, {
        awb: newAwb, status: "NDR", next_attempt: null, address: { line1: "108, Civil Lines", city: "Mumbai", pincode: "400013" },
        payment_mode: "COD", payment_link: null, opted_out: false,
        timeline: [{ at: new Date().toISOString(), event: "DELIVERY_FAILED", detail: String(body.reason_code) }],
      });
      const meta = {
        ndr_id: `NDR-SBX-${n}`, brand: "Wakefit", reason_code: String(body.reason_code ?? "CUSTOMER_NOT_REACHABLE"),
        customer: { name: String(body.customer_name ?? "Test Customer"), phone: "9167021521", preferred_language: (body.language as string | undefined) ?? null },
      };
      this.ndrMeta.set(newAwb, meta);
      out = {
        awb: newAwb, courier_remark: "Phone switched off, no answer at door", attempt_no: 1, attempted_at: new Date().toISOString(), payment_mode: "COD",
        cod_amount: 899, address: this.ships.get(newAwb)!.address, items: [], ...meta,
      };
      if (key && this.idempotency) this.keyStore.set(key, out);
    } else if (req.method === "GET" && resource === "shipments") {
      const s = this.ships.get(awb ?? "");
      if (!s) return this.send(res, 404, { error: { code: "NOT_FOUND", message: "No such shipment" } });
      out = s;
    } else if (req.method === "GET" && resource === "pincodes") {
      const valid = /^[1-9]\d{5}$/.test(awb ?? "");
      out = { pincode: awb, valid, serviceable: valid && !this.unserviceable.has(awb ?? "") };
    } else if (req.method === "POST" && resource === "shipments") {
      const s = this.ships.get(awb ?? "");
      if (!s) return this.send(res, 404, { error: { code: "NOT_FOUND", message: "No such shipment" } });
      if (action === "reattempt") {
        if (body.slot !== "morning" && body.slot !== "afternoon" && body.slot !== "evening") {
          return this.send(res, 422, { error: { code: "BAD_SLOT", message: "slot must be morning, afternoon or evening" } });
        }
        s.status = "REATTEMPT_SCHEDULED";
        s.next_attempt = { date: String(body.date), slot: String(body.slot) };
        s.timeline.push({ at: new Date().toISOString(), event: "REATTEMPT_SCHEDULED", detail: `${body.date} ${body.slot}` });
      } else if (action === "address") {
        s.address = { line1: String(body.line1), city: String(body.city), pincode: String(body.pincode), landmark: String(body.landmark) };
        s.timeline.push({ at: new Date().toISOString(), event: "ADDRESS_UPDATED", detail: String(body.line1) });
      } else if (action === "payment-mode") {
        s.payment_mode = "PREPAID_PENDING";
        s.payment_link = `https://pay.example/${s.awb}`;
        s.timeline.push({ at: new Date().toISOString(), event: "PAYMENT_MODE_CHANGED", detail: "prepaid" });
      } else if (action === "rto") {
        s.status = "RTO_CONFIRMED";
        s.next_attempt = null;
        s.timeline.push({ at: new Date().toISOString(), event: "RTO_CONFIRMED", detail: String(body.reason ?? "") });
      } else if (action === "opt-out") {
        s.opted_out = true;
        s.timeline.push({ at: new Date().toISOString(), event: "OPTED_OUT", detail: "" });
      }
      this.applied.push({ awb: s.awb, action: action ?? "", body, key });
      out = {
        awb: s.awb,
        status: s.status,
        next_attempt: s.next_attempt,
        address: s.address,
        payment_mode: s.payment_mode,
        payment_link: s.payment_link,
        opted_out: s.opted_out,
      };
      if (key && this.idempotency) this.keyStore.set(key, out);
    } else {
      status = 404;
      out = { error: { code: "NOT_FOUND", message: "no route" } };
    }

    if (fault === "500_after_apply") return this.send(res, 500, { error: { code: "INTERNAL", message: "boom" } });
    if (fault === "drop_after_apply") return void req.socket.destroy();
    if (fault === "hang_after_apply") return void this.onHang?.();
    return this.send(res, status, out);
  }
}
