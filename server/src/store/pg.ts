import { and, asc, desc, eq, ilike, isNotNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { conversations, llmCalls, messages, suppressions, timelineEvents, tmsWrites } from "../db/schema.js";
import {
  KeyedMutex,
  type ConversationFilter, type ConversationRecord, type LlmCallRecord, type MessageRecord, type NewConversation, type Store, type TimelineRecord, type WriteRecord, type WriteStatus,
} from "./types.js";

type ConvRow = typeof conversations.$inferSelect;
type WriteRow = typeof tmsWrites.$inferSelect;

const toConv = (r: ConvRow): ConversationRecord => r as unknown as ConversationRecord;
const toWrite = (r: WriteRow): WriteRecord => r as unknown as WriteRecord;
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

  async listConversations(f: ConversationFilter = {}) {
    const where: SQL[] = [];
    if (f.status) where.push(eq(conversations.status, f.status));
    if (f.brand) where.push(eq(conversations.brand, f.brand));
    if (f.reason) where.push(eq(conversations.reasonCode, f.reason));
    if (f.language) where.push(eq(conversations.language, f.language));
    if (f.outcome) where.push(eq(conversations.outcome, f.outcome));
    if (f.mode) where.push(eq(conversations.mode, f.mode));
    if (f.needsHuman !== undefined) where.push(eq(conversations.needsHuman, f.needsHuman));
    if (f.q) {
      const like = `%${escapeLike(f.q)}%`;
      where.push(or(ilike(conversations.awb, like), ilike(conversations.customerName, like), ilike(conversations.brand, like))!);
    }
    const rows = await this.db
      .select()
      .from(conversations)
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(conversations.updatedAt))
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

  async dueReminders(now: Date, limit = 50) {
    const rows = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.status, "active"), eq(conversations.mode, "bot"), isNotNull(conversations.reminderDueAt), lte(conversations.reminderDueAt, now)))
      .orderBy(asc(conversations.reminderDueAt))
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

  async isSuppressed(phoneHash: string) {
    const [row] = await this.db.select({ h: suppressions.phoneHash }).from(suppressions).where(eq(suppressions.phoneHash, phoneHash)).limit(1);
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
