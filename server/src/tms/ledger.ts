import { createHash } from "node:crypto";
import type { WriteRequest } from "../agent/types.js";
import type { Store, WriteRecord } from "../store/types.js";
import { TmsRejectedError, TmsUnavailableError, type TmsClient, type TmsEvent, type WriteOutcome } from "./client.js";
import { Priority } from "./limiter.js";
import type { Shipment, WriteResult } from "./types.js";
import { verifiers } from "./verify.js";

/**
 * Every write to the TMS goes through here.
 *
 *  1. Look at the shipment first. Never write over an RTO, never write for an opted-out
 *     shipment, and skip the write if the shipment is already in the wanted state.
 *  2. Record the intent (unique idempotency key) BEFORE calling the TMS.
 *  3. Call with that key. A lost response is settled by reading the shipment back.
 *  4. Record what happened, and put it on the shipment timeline.
 *
 * The key encodes the conversation, shipment, action, decision number and payload, so a
 * retry of the same decision reuses it, while a genuinely new decision (the customer
 * changed their mind) gets a new one. The TMS replays a reused key with a different
 * payload silently, so the payload has to be part of the key.
 */
export type LedgerResult =
  | { ok: true; result: WriteResult; replay: boolean; verified: boolean; skipped: boolean }
  | { ok: false; reason: string; definite: boolean };

type Action = "reattempt" | "address" | "payment-mode" | "rto" | "opt-out";

const ACTION: Record<WriteRequest["action"], Action> = {
  reattempt: "reattempt", address: "address", prepaid: "payment-mode", rto: "rto", opt_out: "opt-out",
};

const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, val) => (val && typeof val === "object" && !Array.isArray(val) ? Object.fromEntries(Object.entries(val).sort(([a], [b]) => a.localeCompare(b))) : val));

export function idemKey(conversationId: string, awb: string, action: string, decision: number, payload: unknown): string {
  const h = createHash("sha256").update(`${conversationId}|${awb}|${action}|${decision}|${canonical(payload)}`).digest("hex");
  return `ndr-${h.slice(0, 40)}`;
}

function payloadOf(req: WriteRequest): Record<string, unknown> {
  switch (req.action) {
    case "reattempt": return { date: req.date, slot: req.slot };
    case "address": return { line1: req.line1, landmark: req.landmark, city: req.city, pincode: req.pincode };
    case "prepaid": return { mode: "prepaid" };
    case "rto": return { reason: req.reason };
    case "opt_out": return {};
  }
}

function verifierFor(req: WriteRequest) {
  switch (req.action) {
    case "reattempt": return verifiers.reattempt(req);
    case "address": return verifiers.address(req);
    case "prepaid": return verifiers.paymentMode();
    case "rto": return verifiers.rto();
    case "opt_out": return verifiers.optOut();
  }
}

const asResult = (s: Shipment): WriteResult => ({
  awb: s.awb, status: s.status, next_attempt: s.next_attempt ?? null, address: s.address, payment_mode: s.payment_mode,
  payment_link: (s as { payment_link?: string | null }).payment_link ?? null, opted_out: s.opted_out,
});

/** How long a write whose fate is unknown is looked for on the shipment. */
const GIVE_UP_MS = 6 * 3_600_000;

export class WriteLedger {
  constructor(private readonly store: Store) {}

  async submit(a: { conversationId: string; awb: string; tms: TmsClient; req: WriteRequest; decision: number }): Promise<LedgerResult> {
    const { conversationId, awb, req } = a;
    const action = ACTION[req.action];
    const payload = payloadOf(req);
    const key = idemKey(conversationId, awb, action, a.decision, payload);
    const log = (type: string, detail: Record<string, unknown> = {}) => this.store.addTimeline({ awb, conversationId, type, detail: { action, ...detail } });
    const verify = verifierFor(req);

    // 1. look before writing
    let before: Shipment | null = null;
    try {
      before = await a.tms.getShipment(awb, Priority.chat);
    } catch {
      /* cannot read: continue, the idempotency key still protects the write */
    }
    if (before && action !== "opt-out") {
      if (before.status === "RTO_CONFIRMED" && action !== "rto") {
        await log("tms_write_blocked", { reason: "shipment already marked for return" });
        return { ok: false, reason: "shipment already marked for return", definite: true };
      }
      if (before.opted_out) {
        await log("tms_write_blocked", { reason: "customer opted out" });
        return { ok: false, reason: "customer opted out", definite: true };
      }
    }

    // 2. record the intent first
    const { row, created } = await this.store.insertWrite({ conversationId, awb, action, payload, idemKey: key });
    if (!created && row.status === "applied") {
      await log("tms_write_reused", { idemKey: key.slice(0, 12) });
      return { ok: true, result: (row.response as WriteResult) ?? ({ awb, status: "UNKNOWN" } as WriteResult), replay: true, verified: false, skipped: true };
    }
    if (created) await log("tms_write_started", { payload, idemKey: key.slice(0, 12) });

    // already in the wanted state: nothing to send
    if (before && verify(before)) {
      const res = asResult(before);
      await this.store.updateWrite(row.id, { status: "applied", response: res as Record<string, unknown>, error: null });
      await log("tms_write_applied", { skipped: true, note: "shipment already in the wanted state" });
      return { ok: true, result: res, replay: false, verified: true, skipped: true };
    }

    // the shipment already has another slot (an earlier choice, or someone booked it elsewhere). The TMS keeps one
    // booking per shipment, so this moves it; the trail says so, in case two people were working on it
    const slot = before?.status === "REATTEMPT_SCHEDULED" ? before.next_attempt : null;
    if (created && req.action === "reattempt" && slot) await log("tms_booking_moved", { from: { date: slot.date, slot: slot.slot }, to: { date: req.date, slot: req.slot } });

    // 3. call, with retries and read-back inside the client
    let attempts = row.attempts;
    const events: TmsEvent[] = [];
    const tms = a.tms.withEvents((e) => events.push(e));
    try {
      const out = await this.call(tms, awb, req, key);
      attempts += events.filter((e) => e.type === "retry").length + 1;
      const retries = events.filter((e) => e.type === "retry").length;
      await this.store.updateWrite(row.id, { status: "applied", attempts, response: out.result as Record<string, unknown>, error: null });
      if (retries) await log("tms_retry", { retries, reasons: events.filter((e) => e.type === "retry").map((e) => (e as { reason: string }).reason) });
      await log("tms_write_applied", { replay: out.replay, verified: out.verified, attempts, status: out.result.status });
      return { ok: true, result: out.result, replay: out.replay, verified: out.verified, skipped: false };
    } catch (err) {
      attempts += events.filter((e) => e.type === "retry").length + 1;
      if (err instanceof TmsRejectedError) {
        await this.store.updateWrite(row.id, { status: "rejected", attempts, error: `${err.code ?? err.status}: ${err.message}` });
        await log("tms_write_rejected", { code: err.code, status: err.status, message: err.message });
        return { ok: false, reason: err.message, definite: true };
      }
      const ambiguous = err instanceof TmsUnavailableError ? err.ambiguous : true;
      await this.store.updateWrite(row.id, { status: ambiguous ? "unknown" : "rejected", attempts, error: err instanceof Error ? err.message : String(err) });
      await log("tms_write_failed", { ambiguous, message: err instanceof Error ? err.message : String(err) });
      return { ok: false, reason: err instanceof Error ? err.message : "TMS unavailable", definite: !ambiguous };
    }
  }

  private call(tms: TmsClient, awb: string, req: WriteRequest, key: string): Promise<WriteOutcome> {
    const v = verifierFor(req);
    switch (req.action) {
      case "reattempt": return tms.reattempt(awb, { date: req.date, slot: req.slot, note: "confirmed by customer on chat" }, key, Priority.chat, v);
      case "address": return tms.address(awb, { line1: req.line1, landmark: req.landmark, city: req.city, pincode: req.pincode }, key, Priority.chat, v);
      case "prepaid": return tms.paymentMode(awb, key, Priority.chat, v);
      case "rto": return tms.rto(awb, req.reason, key, Priority.chat, v);
      case "opt_out": return tms.optOut(awb, key, Priority.chat, v);
    }
  }

  /** Re-check writes left pending or unknown (for example after a crash) and settle them against the TMS. */
  async reconcile(tms: (apiKey: string) => TmsClient, keyOf: (conversationId: string | null) => Promise<string | null>, onApplied?: (w: WriteRecord, req: WriteRequest, s: Shipment) => Promise<void>): Promise<number> {
    let settled = 0;
    const rows: WriteRecord[] = [...(await this.store.listWrites({ status: "pending" })), ...(await this.store.listWrites({ status: "unknown" }))];
    for (const w of rows) {
      const apiKey = await keyOf(w.conversationId);
      if (!apiKey) continue;
      const client = tms(apiKey);
      try {
        const s = await client.getShipment(w.awb, Priority.reconcile);
        const req = rowToRequest(w);
        if (req && verifierFor(req)(s)) {
          await this.store.updateWrite(w.id, { status: "applied", response: asResult(s) as Record<string, unknown>, error: null });
          await this.store.addTimeline({ awb: w.awb, conversationId: w.conversationId, type: "tms_write_reconciled", detail: { action: w.action, result: "applied" } });
          settled++;
          await onApplied?.(w, req, s);
        } else if (Date.now() - w.createdAt.getTime() > GIVE_UP_MS) {
          // hours later and the shipment still does not show it: it never arrived. Stop asking.
          await this.store.updateWrite(w.id, { status: "rejected", error: "never reached the TMS" });
          await this.store.addTimeline({ awb: w.awb, conversationId: w.conversationId, type: "tms_write_rejected", detail: { action: w.action, message: "it never reached the TMS" } });
        }
      } catch {
        /* try again next pass */
      }
    }
    return settled;
  }
}

function rowToRequest(w: WriteRecord): WriteRequest | null {
  const p = w.payload as Record<string, string>;
  switch (w.action) {
    case "reattempt": return { action: "reattempt", date: p.date!, slot: p.slot as "morning" };
    case "address": return { action: "address", line1: p.line1!, landmark: p.landmark!, city: p.city!, pincode: p.pincode! };
    case "payment-mode": return { action: "prepaid" };
    case "rto": return { action: "rto", reason: p.reason ?? "" };
    case "opt-out": return { action: "opt_out" };
    default: return null;
  }
}
