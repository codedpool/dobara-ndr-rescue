import type { BrandRecord } from "../agent/brand.js";
import type { DialogueState } from "../agent/types.js";

export type ConvStatus = "active" | "resolved" | "closed" | "opted_out" | "handed_off" | "no_reply";
export type ConvSource = "poller" | "eval" | "chat";

export interface ConversationRecord {
  id: string;
  awb: string;
  ndrId: string | null;
  tmsApiKey: string;
  tmsKeyHash: string;
  brand: string;
  reasonCode: string;
  courierRemark: string | null;
  customerName: string;
  customerPhone: string;
  phoneHash: string;
  city: string;
  codAmount: number;
  attemptNo: number;
  preferredLanguage: string | null;
  language: string | null;
  script: string | null;
  status: ConvStatus;
  /** Outcome, or `archived` for backlog closed in bulk without an answer (see ARCHIVED). */
  outcome: string | null;
  mode: "bot" | "human";
  humanOwner: string | null;
  leaseUntil: Date | null;
  needsHuman: boolean;
  needsHumanReason: string | null;
  state: DialogueState;
  source: ConvSource;
  reminderDueAt: Date | null;
  reminderSent: boolean;
  /** When the delivery failed. Null if the TMS did not say. */
  attemptedAt: Date | null;
  startedAt: Date;
  firstContactAt: Date | null;
  lastMessageAt: Date | null;
  lastCustomerAt: Date | null;
  resolvedAt: Date | null;
  updatedAt: Date;
}

export type NewConversation = Pick<
  ConversationRecord,
  | "awb" | "ndrId" | "tmsApiKey" | "tmsKeyHash" | "brand" | "reasonCode" | "courierRemark" | "customerName" | "customerPhone" | "phoneHash"
  | "city" | "codAmount" | "attemptNo" | "preferredLanguage" | "state" | "source"
> & Partial<Pick<ConversationRecord, "status" | "startedAt" | "attemptedAt">>;

export interface MessageRecord {
  id: number;
  conversationId: string;
  role: "customer" | "agent" | "human" | "system";
  text: string;
  meta: Record<string, unknown>;
  createdAt: Date;
}

export interface TimelineRecord {
  id: number;
  awb: string;
  conversationId: string | null;
  type: string;
  detail: Record<string, unknown>;
  createdAt: Date;
}

export type WriteStatus = "pending" | "applied" | "rejected" | "unknown";

export interface WriteRecord {
  id: string;
  conversationId: string | null;
  awb: string;
  action: string;
  payload: Record<string, unknown>;
  idemKey: string;
  status: WriteStatus;
  attempts: number;
  response: Record<string, unknown> | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LlmCallRecord {
  conversationId: string | null;
  purpose: string;
  model: string;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number;
  createdAt?: Date;
}

export type CallStatus = "ringing" | "in_progress" | "completed" | "missed" | "declined" | "failed";
export type CallTrigger = "auto" | "ops" | "customer";

export interface CallRecord {
  id: string;
  conversationId: string;
  awb: string;
  trigger: CallTrigger;
  requestedBy: string | null;
  status: CallStatus;
  ringingUntil: Date;
  answeredAt: Date | null;
  endedAt: Date | null;
  endReason: string | null;
  turns: number;
  ttsChars: number;
  sttSeconds: number;
  costInr: number;
  createdAt: Date;
}
export type NewCall = Pick<CallRecord, "conversationId" | "awb" | "trigger" | "requestedBy" | "ringingUntil" | "createdAt">;

/**
 * Outcome of conversations closed in bulk because nobody could ever answer them (the sandbox's own backlog).
 * They stay in the database and in search, but the default list and the headline numbers leave them out.
 */
export const ARCHIVED = "archived";

/** Statuses nothing more will happen to unless the customer writes again. */
export const FINISHED: ConvStatus[] = ["resolved", "closed", "opted_out"];

/** The agent cannot take this one further and nobody is on it. The queue, its filter and the headline number all mean this. */
export const waitsForPerson = (c: Pick<ConversationRecord, "status" | "needsHuman" | "mode" | "leaseUntil">, now = new Date()): boolean =>
  (c.status === "handed_off" || c.status === "no_reply" || (c.status === "active" && c.needsHuman)) &&
  !(c.mode === "human" && c.leaseUntil !== null && c.leaseUntil > now);

export interface ConversationFilter {
  status?: string;
  brand?: string;
  reason?: string;
  language?: string;
  outcome?: string;
  /** Waiting for a person right now (see waitsForPerson). */
  needsHuman?: boolean;
  mode?: string;
  q?: string;
  source?: string;
  limit?: number;
  offset?: number;
}

export const MAX_INBOX_ATTEMPTS = 5;

export type InboxStatus ="new" | "claimed" | "done" | "failed" | "skipped";

export interface InboxRecord {
  ndrId: string;
  tmsKeyHash: string;
  awb: string;
  payload: Record<string, unknown>;
  status: InboxStatus;
  attempts: number;
  claimedUntil: Date | null;
  lastError: string | null;
  receivedAt: Date;
  processedAt: Date | null;
}

/** Lean per-conversation numbers for the metrics page. */
export interface StatsRow {
  id: string;
  brand: string;
  reasonCode: string;
  language: string | null;
  status: ConvStatus;
  outcome: string | null;
  needsHuman: boolean;
  mode: ConversationRecord["mode"];
  leaseUntil: Date | null;
  source: ConvSource;
  attemptedAt: Date | null;
  startedAt: Date;
  firstContactAt: Date | null;
  resolvedAt: Date | null;
  /** Messages we sent (bot and human). Channel cost is per message; lines spoken on a call are not messages. */
  sent: number;
  llmUsd: number;
  calls: number;
  callsAnswered: number;
  voiceInr: number;
}

export interface Store {
  createConversation(n: NewConversation): Promise<ConversationRecord>;
  getConversation(id: string): Promise<ConversationRecord | null>;
  conversationsByAwb(awb: string): Promise<ConversationRecord[]>;

  /** Which of these NDR ids are already in the inbox. */
  knownNdrIds(ids: string[]): Promise<Set<string>>;
  /** Insert new NDRs; ones already there are ignored. Returns how many were new. */
  enqueueNdrs(rows: Pick<InboxRecord, "ndrId" | "tmsKeyHash" | "awb" | "payload">[]): Promise<number>;
  /** Take up to `limit` unprocessed NDRs (new, or claimed by a worker that died). Safe with several workers. */
  claimNdrs(limit: number, now: Date, leaseMs: number): Promise<InboxRecord[]>;
  finishNdr(ndrId: string, status: "done" | "skipped" | "failed", error?: string | null): Promise<void>;
  /** Put a claimed NDR back for another try, or mark it failed once it has used its attempts. */
  retryNdr(ndrId: string, error: string): Promise<void>;
  inboxCounts(): Promise<Record<string, number>>;

  listConversations(f?: ConversationFilter): Promise<ConversationRecord[]>;
  updateConversation(id: string, patch: Partial<ConversationRecord>): Promise<ConversationRecord>;
  dueReminders(now: Date, limit?: number): Promise<ConversationRecord[]>;
  /** When the next reminder, call or opener falls due, or the next takeover runs out. Null when nothing is waiting. */
  nextDueAt(): Promise<Date | null>;
  /** Unfinished conversations still marked as a person's although their takeover has run out. */
  lapsedTakeovers(now: Date, limit?: number): Promise<ConversationRecord[]>;
  /** Conversations the agent owes an answer: the customer wrote before `before` and nothing has gone back since. */
  unanswered(before: Date, limit?: number): Promise<ConversationRecord[]>;

  addMessage(m: Pick<MessageRecord, "conversationId" | "role" | "text"> & { meta?: Record<string, unknown> }): Promise<MessageRecord>;
  listMessages(conversationId: string): Promise<MessageRecord[]>;
  /** The newest message of each conversation, for list previews. */
  lastMessages(conversationIds: string[]): Promise<Map<string, MessageRecord>>;
  statsRows(f?: { source?: string }): Promise<StatsRow[]>;

  createCall(c: NewCall): Promise<CallRecord>;
  updateCall(id: string, patch: Partial<Omit<CallRecord, "id" | "conversationId">>): Promise<CallRecord>;
  getCall(id: string): Promise<CallRecord | null>;
  /** Newest first. */
  listCalls(conversationId: string): Promise<CallRecord[]>;

  addTimeline(e: { awb: string; conversationId?: string | null; type: string; detail?: Record<string, unknown> }): Promise<void>;
  listTimeline(awb: string): Promise<TimelineRecord[]>;

  listBrands(): Promise<BrandRecord[]>;
  saveBrand(name: string, config: Record<string, unknown>, by: string): Promise<BrandRecord>;
  /** Every brand we have had a shipment from. */
  brandNames(): Promise<string[]>;

  /** Insert-or-get by idempotency key. */
  insertWrite(w: Pick<WriteRecord, "conversationId" | "awb" | "action" | "payload" | "idemKey">): Promise<{ row: WriteRecord; created: boolean }>;
  updateWrite(id: string, patch: Partial<Pick<WriteRecord, "status" | "attempts" | "response" | "error">>): Promise<WriteRecord>;
  listWrites(f?: { awb?: string; status?: WriteStatus }): Promise<WriteRecord[]>;

  /** With `awb`, only a STOP given for that shipment counts; without it, any STOP from this phone does. */
  isSuppressed(phoneHash: string, awb?: string): Promise<boolean>;
  suppress(phoneHash: string, awb: string, reason?: string): Promise<void>;

  recordLlmCall(c: LlmCallRecord): Promise<void>;
  listLlmCalls(): Promise<LlmCallRecord[]>;
  /** Total model spend so far (USD); seeds the in-process spend cap at startup. */
  llmSpendTotal(): Promise<number>;

  /** Runs fn with exclusive access to one conversation (single process). */
  withLock<T>(conversationId: string, fn: () => Promise<T>): Promise<T>;
}

/** Tiny keyed mutex so two messages for one conversation never interleave. */
export class KeyedMutex {
  private tails = new Map<string, Promise<unknown>>();
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => mine);
    this.tails.set(key, tail);
    await prev.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
