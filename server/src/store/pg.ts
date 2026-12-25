import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, isNull, lte, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { brands, calls, conversations, llmCalls, messages, ndrInbox, suppressions, timelineEvents, tmsWrites } from "../db/schema.js";
import {
  ARCHIVED, FINISHED,
  KeyedMutex, MAX_INBOX_ATTEMPTS,
  type InboxRecord, type InboxStatus, type StatsRow, type CallRecord, type NewCall,
  type ConversationFilter, type ConversationRecord, type LlmCallRecord, type MessageRecord, type NewConversation, type Store, type TimelineRecord, type WriteRecord, type WriteStatus,
} from "./types.js";

type ConvRow = typeof conversations.$inferSelect;
type WriteRow = typeof tmsWrites.$inferSelect;

const toConv = (r: ConvRow): ConversationRecord => r as unknown as ConversationRecord;
const toWrite = (r: WriteRow): WriteRecord => r as unknown as WriteRecord;
const toCall = (r: typeof calls.$inferSelect): CallRecord => ({ ...r, costInr: Number(r.costInr) }) as CallRecord;
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Postgres-backed store (Neon). Same contract as MemoryStore. */
export class PgStore implements Store {
  private mutex = new KeyedMutex();
  constructor(private readonly db: Db) {}

  // ---- conversations -------------------------------------------------------

  async createConversation(n: NewConversation) {
    // stamp times from the app clock so they compare cleanly with the times the app writes later
    const now = new Date();
    const values = { startedAt: now, ...n, updatedAt: now } as unknown as typeof conversations.$inferInsert;
    const [row] = await this.db.insert(conversations).values(values).returning();
    return toConv(row!);
  }

  async getConversation(id: string) {
    const [row] = await this.db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
    return row ? toConv(row) : null;
  }

  async conversationsByAwb(awb: string) {
    const rows = await this.db.select().from(conversations).where(eq(conversations.awb, awb)).orderBy(asc(conversations.startedAt));
    return rows.map(toConv);
  }

  // ---- NDR inbox -----------------------------------------------------------------

  async knownNdrIds(ids: string[]) {
    if (!ids.length) return new Set<string>();
    const rows = await this.db.select({ id: ndrInbox.ndrId }).from(ndrInbox).where(inArray(ndrInbox.ndrId, ids));
    return new Set(rows.map((r) => r.id));
  }

  async enqueueNdrs(rows: Pick<InboxRecord, "ndrId" | "tmsKeyHash" | "awb" | "payload">[]) {
    if (!rows.length) return 0;
    const inserted = await this.db.insert(ndrInbox).values(rows).onConflictDoNothing({ target: ndrInbox.ndrId }).returning({ id: ndrInbox.ndrId });
    return inserted.length;
  }

  async claimNdrs(limit: number, now: Date, leaseMs: number) {
    const until = new Date(now.getTime() + leaseMs);
    const rows = await this.db.execute(sql`
      update ndr_inbox set status = 'claimed', attempts = attempts + 1, claimed_until = ${until.toISOString()}::timestamptz
      where ndr_id in (
        select ndr_id from ndr_inbox
        where attempts < ${MAX_INBOX_ATTEMPTS} and (status = 'new' or (status = 'claimed' and claimed_until < ${now.toISOString()}::timestamptz))
        order by received_at
        limit ${limit}
        for update skip locked
      )
      returning ndr_id, tms_key_hash, awb, payload, status, attempts, claimed_until, last_error, received_at, processed_at`);
    return [...rows].map((r) => ({
      ndrId: r.ndr_id as string, tmsKeyHash: r.tms_key_hash as string, awb: r.awb as string, payload: r.payload as Record<string, unknown>,
      status: r.status as InboxStatus, attempts: r.attempts as number, claimedUntil: r.claimed_until ? new Date(r.claimed_until as string) : null,
      lastError: (r.last_error as string | null) ?? null, receivedAt: new Date(r.received_at as string), processedAt: r.processed_at ? new Date(r.processed_at as string) : null,
    })) satisfies InboxRecord[];
  }

  async finishNdr(ndrId: string, status: "done" | "skipped" | "failed", error: string | null = null) {
    await this.db.update(ndrInbox).set({ status, lastError: error, claimedUntil: null, processedAt: new Date() }).where(eq(ndrInbox.ndrId, ndrId));
  }

  async retryNdr(ndrId: string, error: string) {
    await this.db
      .update(ndrInbox)
      .set({
        status: sql`case when ${ndrInbox.attempts} >= ${MAX_INBOX_ATTEMPTS} then 'failed' else 'new' end`,
        lastError: error, claimedUntil: null,
        processedAt: sql`case when ${ndrInbox.attempts} >= ${MAX_INBOX_ATTEMPTS} then now() else null end`,
      })
      .where(eq(ndrInbox.ndrId, ndrId));
  }

  async inboxCounts() {
    const rows = await this.db.select({ status: ndrInbox.status, n: sql<number>`count(*)::int` }).from(ndrInbox).groupBy(ndrInbox.status);
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  }

  async listConversations(f: ConversationFilter = {}) {
    const where: SQL[] = [];
    if (f.status) where.push(eq(conversations.status, f.status));
    if (f.brand) where.push(eq(conversations.brand, f.brand));
    if (f.reason) where.push(eq(conversations.reasonCode, f.reason));
    if (f.language) where.push(eq(conversations.language, f.language));
    if (f.outcome) where.push(eq(conversations.outcome, f.outcome));
    if (f.mode) where.push(eq(conversations.mode, f.mode));
    if (f.source) where.push(eq(conversations.source, f.source));
    // waitsForPerson, in SQL
    const waiting = sql`((${conversations.status} in ('handed_off', 'no_reply') or (${conversations.status} = 'active' and ${conversations.needsHuman})) and not (${conversations.mode} = 'human' and coalesce(${conversations.leaseUntil} > now(), false)))`;
    if (f.needsHuman !== undefined) where.push(f.needsHuman ? waiting : sql`not ${waiting}`);
    if (f.q) {
      const like = `%${escapeLike(f.q)}%`;
      where.push(or(ilike(conversations.awb, like), ilike(conversations.customerName, like), ilike(conversations.brand, like))!);
    }
    if (!f.outcome && !f.q) where.push(sql`${conversations.outcome} is distinct from ${ARCHIVED}`);
    // whoever is waiting for a person comes first, so paging can never push them off the first page
    const rows = await this.db
      .select()
      .from(conversations)
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(waiting), desc(conversations.updatedAt), desc(conversations.id))
      .limit(Math.min(f.limit ?? 200, 1000))
      .offset(f.offset ?? 0);
    return rows.map(toConv);
  }

  async updateConversation(id: string, patch: Partial<ConversationRecord>) {
    const { id: _id, ...rest } = patch;
    const [row] = await this.db
      .update(conversations)
      .set({ ...(rest as Partial<typeof conversations.$inferInsert>), updatedAt: new Date() })
      .where(eq(conversations.id, id))
      .returning();
    if (!row) throw new Error(`no conversation ${id}`);
    return toConv(row);
  }

  async unanswered(before: Date, limit = 25) {
    const c = conversations;
    const rows = await this.db
      .select()
      .from(c)
      .where(and(eq(c.status, "active"), eq(c.mode, "bot"), lte(c.lastCustomerAt, before), or(isNull(c.lastMessageAt), gt(c.lastCustomerAt, c.lastMessageAt))))
      .orderBy(asc(c.lastCustomerAt))
      .limit(limit);
    return rows.map(toConv);
  }

  async dueReminders(now: Date, limit = 50) {
    const rows = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.status, "active"), eq(conversations.mode, "bot"), isNotNull(conversations.reminderDueAt), lte(conversations.reminderDueAt, now)))
      .orderBy(asc(conversations.reminderDueAt))
      .limit(limit);
    return rows.map(toConv);
  }

  async nextDueAt() {
    const c = conversations;
    const [reminder] = await this.db.select({ at: c.reminderDueAt }).from(c)
      .where(and(eq(c.status, "active"), eq(c.mode, "bot"), isNotNull(c.reminderDueAt))).orderBy(asc(c.reminderDueAt)).limit(1);
    const [hold] = await this.db.select({ at: c.leaseUntil }).from(c)
      .where(and(eq(c.mode, "human"), isNotNull(c.leaseUntil), notInArray(c.status, FINISHED))).orderBy(asc(c.leaseUntil)).limit(1);
    const times = [reminder?.at, hold?.at].filter((d): d is Date => !!d).map((d) => d.getTime());
    return times.length ? new Date(Math.min(...times)) : null;
  }

  async lapsedTakeovers(now: Date, limit = 50) {
    const rows = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.mode, "human"), lte(conversations.leaseUntil, now), notInArray(conversations.status, FINISHED)))
      .orderBy(asc(conversations.leaseUntil))
      .limit(limit);
    return rows.map(toConv);
  }

  // ---- messages / timeline ---------------------------------------------------

  async addMessage(m: Pick<MessageRecord, "conversationId" | "role" | "text"> & { meta?: Record<string, unknown> }) {
    const [row] = await this.db.insert(messages).values({ conversationId: m.conversationId, role: m.role, text: m.text, meta: m.meta ?? {} }).returning();
    return row as MessageRecord;
  }

  async listMessages(conversationId: string) {
    const rows = await this.db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.id));
    return rows as MessageRecord[];
  }

  async lastMessages(conversationIds: string[]) {
    const out = new Map<string, MessageRecord>();
    if (!conversationIds.length) return out;
    const rows = await this.db
      .selectDistinctOn([messages.conversationId])
      .from(messages)
      .where(inArray(messages.conversationId, conversationIds))
      .orderBy(messages.conversationId, desc(messages.id));
    for (const r of rows) out.set(r.conversationId, r as MessageRecord);
    return out;
  }

  async statsRows(f: { source?: string } = {}) {
    const rows = await this.db
      .select({
        id: conversations.id, brand: conversations.brand, reasonCode: conversations.reasonCode, language: conversations.language,
        status: conversations.status, outcome: conversations.outcome, needsHuman: conversations.needsHuman, source: conversations.source,
        mode: conversations.mode, leaseUntil: conversations.leaseUntil,
        attemptedAt: conversations.attemptedAt, startedAt: conversations.startedAt, firstContactAt: conversations.firstContactAt, resolvedAt: conversations.resolvedAt,
        // the outer id is written out in full: drizzle renders ${conversations.id} as a bare "id", which inside these
        // subqueries resolves to the inner table's own bigint id and fails (uuid = bigint)
        sent: sql<number>`(select count(*)::int from ${messages} m where m.conversation_id = "conversations"."id" and m.role in ('agent', 'human') and m.meta->>'channel' is distinct from 'voice')`,
        llmUsd: sql<string>`(select coalesce(sum(l.cost_usd), 0)::text from ${llmCalls} l where l.conversation_id = "conversations"."id")`,
        calls: sql<number>`(select count(*)::int from ${calls} k where k.conversation_id = "conversations"."id")`,
        callsAnswered: sql<number>`(select count(k.answered_at)::int from ${calls} k where k.conversation_id = "conversations"."id")`,
        voiceInr: sql<string>`(select coalesce(sum(k.cost_inr), 0)::text from ${calls} k where k.conversation_id = "conversations"."id")`,
      })
      .from(conversations)
      .where(f.source ? eq(conversations.source, f.source) : undefined);
    return rows.map((r) => ({ ...r, llmUsd: Number(r.llmUsd), voiceInr: Number(r.voiceInr) })) as StatsRow[];
  }

  // ---- voice calls ---------------------------------------------------------------

  async createCall(c: NewCall) {
    const [row] = await this.db.insert(calls).values(c).returning();
    return toCall(row!);
  }

  async updateCall(id: string, patch: Partial<Omit<CallRecord, "id" | "conversationId">>) {
    const { costInr, ...rest } = patch;
    const [row] = await this.db.update(calls).set({ ...rest, ...(costInr === undefined ? {} : { costInr: costInr.toFixed(4) }) }).where(eq(calls.id, id)).returning();
    if (!row) throw new Error(`no call ${id}`);
    return toCall(row);
  }

  async getCall(id: string) {
    const [row] = await this.db.select().from(calls).where(eq(calls.id, id)).limit(1);
    return row ? toCall(row) : null;
  }

  async listCalls(conversationId: string) {
    const rows = await this.db.select().from(calls).where(eq(calls.conversationId, conversationId)).orderBy(desc(calls.createdAt));
    return rows.map(toCall);
  }

  async listBrands() {
    return this.db.select({ name: brands.name, config: brands.config, updatedAt: brands.updatedAt, updatedBy: brands.updatedBy }).from(brands);
  }
  async saveBrand(name: string, config: Record<string, unknown>, by: string) {
    const v = { config, updatedAt: new Date(), updatedBy: by };
    const [r] = await this.db.insert(brands).values({ name, ...v }).onConflictDoUpdate({ target: brands.name, set: v })
      .returning({ name: brands.name, config: brands.config, updatedAt: brands.updatedAt, updatedBy: brands.updatedBy });
    return r!;
  }
  async brandNames() {
    return (await this.db.selectDistinct({ brand: conversations.brand }).from(conversations)).map((r) => r.brand);
  }

  async addTimeline(e: { awb: string; conversationId?: string | null; type: string; detail?: Record<string, unknown> }) {
    await this.db.insert(timelineEvents).values({ awb: e.awb, conversationId: e.conversationId ?? null, type: e.type, detail: e.detail ?? {} });
  }

  async listTimeline(awb: string) {
    const rows = await this.db.select().from(timelineEvents).where(eq(timelineEvents.awb, awb)).orderBy(asc(timelineEvents.id));
    return rows as TimelineRecord[];
  }

  // ---- write ledger ------------------------------------------------------------

  async insertWrite(w: Pick<WriteRecord, "conversationId" | "awb" | "action" | "payload" | "idemKey">) {
    const inserted = await this.db.insert(tmsWrites).values(w).onConflictDoNothing({ target: tmsWrites.idemKey }).returning();
    if (inserted[0]) return { row: toWrite(inserted[0]), created: true };
    const [existing] = await this.db.select().from(tmsWrites).where(eq(tmsWrites.idemKey, w.idemKey)).limit(1);
    if (!existing) throw new Error("idempotency key vanished after conflict");
    return { row: toWrite(existing), created: false };
  }

  async updateWrite(id: string, patch: Partial<Pick<WriteRecord, "status" | "attempts" | "response" | "error">>) {
    const [row] = await this.db.update(tmsWrites).set({ ...patch, updatedAt: new Date() }).where(eq(tmsWrites.id, id)).returning();
    if (!row) throw new Error(`no write ${id}`);
    return toWrite(row);
  }

  async listWrites(f: { awb?: string; status?: WriteStatus } = {}) {
    const where: SQL[] = [];
    if (f.awb) where.push(eq(tmsWrites.awb, f.awb));
    if (f.status) where.push(eq(tmsWrites.status, f.status));
    const rows = await this.db.select().from(tmsWrites).where(where.length ? and(...where) : undefined).orderBy(asc(tmsWrites.createdAt));
    return rows.map(toWrite);
  }

  // ---- suppression ---------------------------------------------------------------

  async isSuppressed(phoneHash: string, awb?: string) {
    const where = awb === undefined ? eq(suppressions.phoneHash, phoneHash) : and(eq(suppressions.phoneHash, phoneHash), eq(suppressions.awb, awb));
    const [row] = await this.db.select({ h: suppressions.phoneHash }).from(suppressions).where(where).limit(1);
    return !!row;
  }

  async suppress(phoneHash: string, awb: string, reason = "stop") {
    await this.db.insert(suppressions).values({ phoneHash, awb, reason }).onConflictDoNothing();
  }

  // ---- model usage -----------------------------------------------------------------

  async recordLlmCall(c: LlmCallRecord) {
    await this.db.insert(llmCalls).values({
      conversationId: c.conversationId, purpose: c.purpose, model: c.model, promptTokens: c.promptTokens, cachedTokens: c.cachedTokens,
      completionTokens: c.completionTokens, costUsd: c.costUsd.toFixed(8), latencyMs: c.latencyMs,
    });
  }

  async listLlmCalls() {
    const rows = await this.db.select().from(llmCalls).orderBy(asc(llmCalls.id));
    return rows.map((r) => ({ ...r, costUsd: Number(r.costUsd) })) as LlmCallRecord[];
  }

  async llmSpendTotal() {
    const [row] = await this.db.select({ total: sql<string>`coalesce(sum(${llmCalls.costUsd}), 0)` }).from(llmCalls);
    return Number(row?.total ?? 0);
  }

  withLock<T>(conversationId: string, fn: () => Promise<T>) {
    return this.mutex.run(conversationId, fn);
  }
}
