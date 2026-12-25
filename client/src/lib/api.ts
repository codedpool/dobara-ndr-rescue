export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfter?: number) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? "GET",
    headers: opts.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    const retry = Number(res.headers.get("retry-after")) || undefined;
    throw new ApiError(res.status, typeof data.message === "string" ? data.message : `Request failed (${res.status})`, retry);
  }
  return data as T;
}

// ---- shapes the server returns ----------------------------------------------

export type Status = "active" | "resolved" | "closed" | "opted_out" | "handed_off" | "no_reply";

export interface ConversationSummary {
  id: string;
  awb: string;
  brand: string;
  reason: string;
  remark: string | null;
  customerName: string;
  phone: string;
  city: string;
  codAmount: number;
  language: string | null;
  status: Status;
  outcome: string | null;
  mode: "bot" | "human";
  humanOwner: string | null;
  leaseUntil: string | null;
  needsHuman: boolean;
  needsHumanReason: string | null;
  stage: string;
  source: "poller" | "eval" | "chat";
  startedAt: string;
  firstContactAt: string | null;
  lastMessageAt: string | null;
  lastCustomerAt: string | null;
  resolvedAt: string | null;
  updatedAt: string;
  slaBreached: boolean;
  lastMessage: { role: string; text: string; at: string } | null;
}

export interface ConversationDetail {
  conversation: ConversationSummary & {
    attemptNo: number;
    preferredLanguage: string | null;
    reminderDueAt: string | null;
    reminderSent: boolean;
    addressOnFile: { line1: string; pincode: string; city: string };
    dialogue: {
      stage: string;
      pending: Record<string, unknown> | null;
      slots: Record<string, string | undefined>;
      clarify: number;
      decisions: number;
      /** The customer said yes; the booking waits for someone here to approve it. */
      held: boolean;
      lang: string | null;
    };
  };
  messages: { id: number; role: "customer" | "agent" | "human" | "system"; text: string; meta: Record<string, unknown>; at: string }[];
  timeline: { id: number; type: string; detail: Record<string, unknown>; at: string; conversationId: string | null }[];
  /** The agent may ring this customer now. */
  canCall: boolean;
  calls: {
    id: string; trigger: "auto" | "ops" | "customer"; requestedBy: string | null;
    status: "ringing" | "in_progress" | "completed" | "missed" | "declined" | "failed";
    at: string; answeredAt: string | null; endedAt: string | null; endReason: string | null; turns: number; costInr: number;
  }[];
  writes: { id: string; action: string; payload: Record<string, unknown>; status: string; attempts: number; error: string | null; at: string; updatedAt: string }[];
}

export type Lang4 = "en" | "hinglish" | "hi" | "ta";
export interface BrandPolicy {
  tone: "standard" | "warm" | "formal";
  languages: Lang4[];
  actions: { address: boolean; prepaid: boolean; rto: boolean };
  approval: boolean;
  calls: boolean;
}
export interface BrandRow {
  name: string;
  policy: BrandPolicy;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface Breakdown {
  key: string;
  n: number;
  rescued: number;
}

export interface Metrics {
  conversations: number;
  archived: number;
  contacted: number;
  contactedWithin30Pct: number | null;
  active: number;
  resolved: number;
  rescued: number;
  rescuedPct: number | null;
  rto: number;
  optedOut: number;
  noReply: number;
  needsHuman: number;
  resolveMinutesMedian: number | null;
  resolveMinutesP90: number | null;
  calls: { placed: number; answered: number; rescued: number };
  cost: { llmInr: number; channelInr: number; voiceInr: number; totalInr: number; perRescuedInr: number | null; messagesSent: number; model: { usdInr: number; msgCostInr: number; gstRate: number } };
  byLanguage: Breakdown[];
  byReason: Breakdown[];
  byBrand: Breakdown[];
  byOutcome: { key: string; n: number }[];
  llmBudget: { spentUsd: number; capUsd: number };
}

export interface ChatView {
  conversation: { brand: string; firstName: string; awb: string; codAmount: number; status: Status; language: string | null; optedOut: boolean; /** A new attempt, address or payment is booked. */ fixed?: boolean };
  messages: { id: number; from: "customer" | "bot" | "support"; text: string; at: string; spoken: boolean }[];
  voice: { enabled: boolean; languages: Lang4[]; canCall: boolean; call: { status: "ringing" | "in_progress"; trigger: "auto" | "ops" | "customer"; ringingUntil: string } | null };
  /** Calls that are over. */
  calls: { id: string; at: string; answered: boolean; declined: boolean; seconds: number }[];
  /** Demo chats: what happens next if the customer stays silent. */
  skip: "reminder" | "call" | "handoff" | null;
  /** Tap-to-answer buttons while the agent waits for a yes or no. */
  quickReplies?: string[];
}
