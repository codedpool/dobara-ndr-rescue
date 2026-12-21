import type { Shipment, Slot } from "./types.js";
import type { Verifier } from "./client.js";

/**
 * "Did this write already take effect?" checks, run against a fresh read of the shipment
 * after a write whose response was lost. Each compares the TMS's current state with the
 * state the write was meant to produce.
 */
export const verifiers = {
  reattempt: (b: { date: string; slot: Slot }): Verifier => (s: Shipment) =>
    s.status === "REATTEMPT_SCHEDULED" && s.next_attempt?.date === b.date && s.next_attempt?.slot === b.slot,

  address: (b: { line1: string; landmark: string; pincode: string }): Verifier => (s: Shipment) =>
    s.address?.line1 === b.line1 && s.address?.pincode === b.pincode && (s.address?.landmark ?? b.landmark) === b.landmark,

  paymentMode: (): Verifier => (s: Shipment) => /^PREPAID/i.test(s.payment_mode ?? ""),

  rto: (): Verifier => (s: Shipment) => s.status === "RTO_CONFIRMED",

  optOut: (): Verifier => (s: Shipment) => s.opted_out === true,
};
