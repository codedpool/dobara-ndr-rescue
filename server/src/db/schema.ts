import { bigserial, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, boolean } from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** What each brand lets the agent say and do: tone, languages, allowed actions, voice calls. */
export const brands = pgTable("brands", {
  name: text("name").primaryKey(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: text("updated_by"),
});

/** Every NDR the TMS has told us about (inbox). The unique ndr_id makes re-delivery harmless. */
export const ndrInbox = pgTable(
  "ndr_inbox",
  {
    ndrId: text("ndr_id").primaryKey(),
    tmsKeyHash: text("tms_key_hash").notNull(),
    awb: text("awb").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status").notNull().default("new"), // new | claimed | done | failed | skipped
    attempts: integer("attempts").notNull().default(0),
    claimedUntil: ts("claimed_until"),
    lastError: text("last_error"),
    receivedAt: ts("received_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
  },
  (t) => [index("ndr_inbox_status_idx").on(t.status, t.receivedAt), index("ndr_inbox_awb_idx").on(t.awb)],
);

export const pollCursor = pgTable("poll_cursor", {
  key: text("key").primaryKey(), // tms key hash
  page: integer("page").notNull().default(1),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    awb: text("awb").notNull(),
    ndrId: text("ndr_id"),
    tmsApiKey: text("tms_api_key").notNull(), // sandbox key; secret at rest
    tmsKeyHash: text("tms_key_hash").notNull(),
    brand: text("brand").notNull(),
    reasonCode: text("reason_code").notNull(),
    courierRemark: text("courier_remark"),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    phoneHash: text("phone_hash").notNull(),
    city: text("city").notNull(),
    codAmount: integer("cod_amount").notNull().default(0),
    attemptNo: integer("attempt_no").notNull().default(1),
    preferredLanguage: text("preferred_language"),
    language: text("language"), // locked from the customer's first reply
    script: text("script"),
    status: text("status").notNull().default("active"), // active | resolved | closed | opted_out | handed_off | no_reply
    outcome: text("outcome"), // reattempt | address_update | prepaid | rto | opt_out | no_reply | closed | none
    mode: text("mode").notNull().default("bot"), // bot | human
    humanOwner: text("human_owner"),
    leaseUntil: ts("lease_until"),
    needsHuman: boolean("needs_human").notNull().default(false),
    needsHumanReason: text("needs_human_reason"),
    state: jsonb("state").$type<Record<string, unknown>>().notNull().default({}),
    source: text("source").notNull().default("poller"), // poller | eval | chat
    reminderDueAt: ts("reminder_due_at"),
    reminderSent: boolean("reminder_sent").notNull().default(false),
    attemptedAt: ts("attempted_at"), // when the delivery failed, from the TMS
    startedAt: ts("started_at").notNull().defaultNow(),
    firstContactAt: ts("first_contact_at"),
    lastMessageAt: ts("last_message_at"),
    lastCustomerAt: ts("last_customer_at"),
    resolvedAt: ts("resolved_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("conv_awb_idx").on(t.awb),
    index("conv_status_idx").on(t.status, t.updatedAt),
    index("conv_reminder_idx").on(t.reminderDueAt),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id").notNull(),
    role: text("role").notNull(), // customer | agent | human | system
    text: text("text").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("messages_conv_idx").on(t.conversationId, t.id)],
);

/** Append-only. Everything that happens to a shipment lands here. */
export const timelineEvents = pgTable(
  "timeline_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    awb: text("awb").notNull(),
    conversationId: uuid("conversation_id"),
    type: text("type").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("timeline_awb_idx").on(t.awb, t.id), index("timeline_conv_idx").on(t.conversationId, t.id)],
);

/** One row per intended TMS write. The unique idem_key is what makes a retry safe. */
export const tmsWrites = pgTable(
  "tms_writes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id"),
    awb: text("awb").notNull(),
    action: text("action").notNull(), // reattempt | address | payment-mode | rto | opt-out
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    idemKey: text("idem_key").notNull(),
    status: text("status").notNull().default("pending"), // pending | applied | rejected | unknown
    attempts: integer("attempts").notNull().default(0),
    response: jsonb("response").$type<Record<string, unknown>>(),
    error: text("error"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tms_writes_idem_idx").on(t.idemKey), index("tms_writes_status_idx").on(t.status, t.updatedAt), index("tms_writes_awb_idx").on(t.awb)],
);

/** Customers who said STOP. Keyed by a hash of the phone number, never the number. */
export const suppressions = pgTable(
  "suppressions",
  {
    phoneHash: text("phone_hash").notNull(),
    awb: text("awb").notNull(),
    reason: text("reason").notNull().default("stop"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.phoneHash, t.awb] })],
);

/** Voice calls: placed by the agent when a customer goes quiet, by ops, or asked for by the customer. */
export const calls = pgTable(
  "calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull(),
    awb: text("awb").notNull(),
    trigger: text("trigger").notNull(), // auto | ops | customer
    requestedBy: text("requested_by"),
    status: text("status").notNull().default("ringing"), // ringing | in_progress | completed | missed | declined | failed
    ringingUntil: ts("ringing_until").notNull(),
    answeredAt: ts("answered_at"),
    endedAt: ts("ended_at"),
    endReason: text("end_reason"),
    turns: integer("turns").notNull().default(0),
    ttsChars: integer("tts_chars").notNull().default(0),
    sttSeconds: integer("stt_seconds").notNull().default(0),
    costInr: numeric("cost_inr", { precision: 10, scale: 4 }).notNull().default("0"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("calls_conv_idx").on(t.conversationId, t.createdAt)],
);

export const llmCalls = pgTable(
  "llm_calls",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id"),
    purpose: text("purpose").notNull(),
    model: text("model").notNull(),
    promptTokens: integer("prompt_tokens").notNull().default(0),
    cachedTokens: integer("cached_tokens").notNull().default(0),
    completionTokens: integer("completion_tokens").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 12, scale: 8 }).notNull().default("0"),
    latencyMs: integer("latency_ms").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("llm_calls_conv_idx").on(t.conversationId)],
);
