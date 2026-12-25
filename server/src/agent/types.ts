import type { ReasonCode, Slot } from "../tms/types.js";
import type { BrandPolicy } from "./brand.js";
import type { Lang } from "./i18n.js";

export type Intent =
  | "info" // gives details (day, time, address, ...)
  | "yes"
  | "no"
  | "refuse" // does not want the order / wants it returned / cancel
  | "prepaid" // wants to pay online
  | "discount" // asks for a discount, refund or other concession
  | "abuse"
  | "off_topic"
  | "human" // asks for a person
  | "opt_out"
  | "unclear";

export interface Understanding {
  language: "en" | "hi" | "hinglish" | "ta" | "other";
  script: "latin" | "devanagari" | "tamil" | "other";
  intent: Intent;
  datePhrase: string | null;
  /** The model's pick from the valid days; used only when our own parser cannot read the customer's words. */
  day?: string | null;
  slot: Slot | null;
  anyTime: boolean;
  line1: string | null;
  landmark: string | null;
  pincode: string | null;
  confidence: number;
}

export type Pending =
  | { kind: "reattempt"; date: string; slot: Slot }
  | { kind: "address"; line1: string; landmark: string; pincode: string; city: string }
  | { kind: "prepaid" }
  | { kind: "rto"; reason: string };

export type Outcome = "reattempt" | "address_update" | "prepaid" | "rto" | "opt_out" | "closed" | "handed_off" | "no_reply";

export type Stage = "collecting" | "confirming" | "done" | "closed" | "opted_out" | "handed_off";

export interface DialogueState {
  stage: Stage;
  reason: ReasonCode;
  remark: string;
  brand: string;
  name: string;
  city: string;
  onFile: { line1: string; pincode: string };
  lang: Lang | null;
  langLocked: boolean;
  slots: { date?: string; slot?: Slot; line1?: string; landmark?: string; pincode?: string };
  pending: Pending | null;
  clarify: number;
  outcome: Outcome | null;
  decisions: number; // how many writes this conversation has made; feeds idempotency keys
  held?: boolean; // the customer said yes to `pending`, and a person has to approve it before it is booked
  unserviceable?: number; // unserviceable pincodes the customer has given so far
}

export type WriteRequest =
  | { action: "reattempt"; date: string; slot: Slot }
  | { action: "address"; line1: string; landmark: string; city: string; pincode: string }
  | { action: "prepaid" }
  | { action: "rto"; reason: string }
  | { action: "opt_out" };

export type WriteResult = { ok: true; link?: string | null } | { ok: false; reason: string };

export interface Ctx {
  now: Date;
  checkPincode(pincode: string): Promise<{ valid: boolean; serviceable: boolean }>;
  execute(req: WriteRequest, state: DialogueState): Promise<WriteResult>;
  /** Has this very booking already been sent, by a turn that was cut short? */
  underWay?(pending: Pending): boolean;
  /** What the brand lets the agent say and do. Unset: the defaults, everything allowed. */
  policy?: BrandPolicy;
  /** Cash due at the door, for customers who ask. */
  codAmount?: number;
}

export interface StepResult {
  state: DialogueState;
  replies: string[];
  handoff?: { reason: string };
}
