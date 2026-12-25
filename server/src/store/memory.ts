import { randomUUID } from "node:crypto";
import type { BrandRecord } from "../agent/brand.js";
import {
  ARCHIVED, FINISHED, waitsForPerson,
  KeyedMutex, MAX_INBOX_ATTEMPTS,
  type InboxRecord,
  type CallRecord, type NewCall,
  type ConversationFilter, type ConversationRecord, type LlmCallRecord, type MessageRecord, type NewConversation, type Store, type TimelineRecord, type WriteRecord, type WriteStatus,
} from "./types.js";

/** In-memory store for tests and the eval harness. Same behaviour as Postgres, no network. */

export class MemoryStore implements Store {
  convs = new Map<string, ConversationRecord>();
  msgs: MessageRecord[] = [];
  timeline: TimelineRecord[] = [];
  writes: WriteRecord[] = [];
  llm: LlmCallRecord[] = [];
  suppressions = new Map<string, Set<string>>();
  private seq = 1;
  private mutex = new KeyedMutex();

  async createConversation(n: NewConversation) {
    const now = new Date();
    const rec: ConversationRecord = {
      id: randomUUID(), status: "active", startedAt: now, ...n, attemptedAt: n.attemptedAt ?? null,
      language: null, script: null, outcome: null, mode: "bot", humanOwner: null, leaseUntil: null, needsHuman: false, needsHumanReason: null,
      reminderDueAt: null, reminderSent: false, firstContactAt: null, lastMessageAt: null, lastCustomerAt: null, resolvedAt: null, updatedAt: now,
    };
    this.convs.set(rec.id, rec);
    return { ...rec };
  }
  async getConversation(id: string) {
    const c = this.convs.get(id);
    return c ? { ...c } : null;
  }
  async conversationsByAwb(awb: string) {
    return [...this.convs.values()].filter((c) => c.awb === awb).map((c) => ({ ...c }));
  }

  inbox = new Map<string, InboxRecord>();
  async knownNdrIds(ids: string[]) {
    return new Set(ids.filter((i) => this.inbox.has(i)));
  }
  async enqueueNdrs(rows: Pick<InboxRecord, "ndrId" | "tmsKeyHash" | "awb" | "payload">[]) {
    let n = 0;
    for (const r of rows) {
      if (this.inbox.has(r.ndrId)) continue;
      this.inbox.set(r.ndrId, { ...r, status: "new", attempts: 0, claimedUntil: null, lastError: null, receivedAt: new Date(), processedAt: null });
      n++;
    }
    return n;
  }
  async claimNdrs(limit: number, now: Date, leaseMs: number) {
    const rows = [...this.inbox.values()]
      .filter((r) => r.attempts < MAX_INBOX_ATTEMPTS && (r.status === "new" || (r.status === "claimed" && r.claimedUntil !== null && r.claimedUntil < now)))
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime())
      .slice(0, limit);
    for (const r of rows) Object.assign(r, { status: "claimed", attempts: r.attempts + 1, claimedUntil: new Date(now.getTime() + leaseMs) });
    return rows.map((r) => ({ ...r }));
  }
  async finishNdr(ndrId: string, status: "done" | "skipped" | "failed", error: string | null = null) {
    const r = this.inbox.get(ndrId);
    if (r) Object.assign(r, { status, lastError: error, claimedUntil: null, processedAt: new Date() });
  }
  async retryNdr(ndrId: string, error: string) {
    const r = this.inbox.get(ndrId);
    if (!r) return;
    const dead = r.attempts >= MAX_INBOX_ATTEMPTS;
    Object.assign(r, { status: dead ? "failed" : "new", lastError: error, claimedUntil: null, processedAt: dead ? new Date() : null });
  }
  async inboxCounts() {
    const out: Record<string, number> = {};
    for (const r of this.inbox.values()) out[r.status] = (out[r.status] ?? 0) + 1;
    return out;
  }

  async listConversations(f: ConversationFilter = {}) {
    let rows = [...this.convs.values()];
    if (f.status) rows = rows.filter((c) => c.status === f.status);
    if (f.brand) rows = rows.filter((c) => c.brand === f.brand);
    if (f.reason) rows = rows.filter((c) => c.reasonCode === f.reason);
    if (f.language) rows = rows.filter((c) => c.language === f.language);
    if (f.outcome) rows = rows.filter((c) => c.outcome === f.outcome);
    if (f.mode) rows = rows.filter((c) => c.mode === f.mode);
    if (f.source) rows = rows.filter((c) => c.source === f.source);
    if (f.needsHuman !== undefined) rows = rows.filter((c) => waitsForPerson(c) === f.needsHuman);
    if (f.q) rows = rows.filter((c) => (c.awb + c.customerName + c.brand).toLowerCase().includes(f.q!.toLowerCase()));
    if (!f.outcome && !f.q) rows = rows.filter((c) => c.outcome !== ARCHIVED);
    // whoever is waiting for a person comes first, so paging can never push them off the first page
    const waiting = (c: ConversationRecord) => Number(waitsForPerson(c));
    rows.sort((a, b) => waiting(b) - waiting(a) || b.updatedAt.getTime() - a.updatedAt.getTime());
    return rows.slice(f.offset ?? 0, (f.offset ?? 0) + (f.limit ?? 200)).map((c) => ({ ...c }));
  }
  async updateConversation(id: string, patch: Partial<ConversationRecord>) {
    const c = this.convs.get(id);
    if (!c) throw new Error(`no conversation ${id}`);
    Object.assign(c, patch, { updatedAt: new Date() });
    return { ...c };
  }
  async unanswered(before: Date, limit = 25) {
    return [...this.convs.values()]
      .filter((c) => c.status === "active" && c.mode === "bot" && c.lastCustomerAt && c.lastCustomerAt <= before && (!c.lastMessageAt || c.lastCustomerAt > c.lastMessageAt))
      .slice(0, limit)
      .map((c) => ({ ...c }));
  }

  async dueReminders(now: Date, limit = 50) {
    return [...this.convs.values()]
      .filter((c) => c.status === "active" && c.mode === "bot" && c.reminderDueAt && c.reminderDueAt <= now)
      .sort((a, b) => a.reminderDueAt!.getTime() - b.reminderDueAt!.getTime())
      .slice(0, limit)
      .map((c) => ({ ...c }));
  }

  async nextDueAt() {
    const times = [...this.convs.values()].flatMap((c) =>
      c.mode === "bot" ? (c.status === "active" && c.reminderDueAt ? [c.reminderDueAt.getTime()] : [])
        : c.leaseUntil && !FINISHED.includes(c.status) ? [c.leaseUntil.getTime()] : []);
    return times.length ? new Date(Math.min(...times)) : null;
  }

  async lapsedTakeovers(now: Date, limit = 50) {
    return [...this.convs.values()]
      .filter((c) => c.mode === "human" && c.leaseUntil && c.leaseUntil <= now && !FINISHED.includes(c.status))
      .slice(0, limit)
      .map((c) => ({ ...c }));
  }

  async addMessage(m: Pick<MessageRecord, "conversationId" | "role" | "text"> & { meta?: Record<string, unknown> }) {
    const rec: MessageRecord = { id: this.seq++, meta: {}, createdAt: new Date(), ...m };
    this.msgs.push(rec);
    return rec;
  }
  async listMessages(conversationId: string) {
    return this.msgs.filter((m) => m.conversationId === conversationId);
  }
  async lastMessages(conversationIds: string[]) {
    const want = new Set(conversationIds);
    const out = new Map<string, MessageRecord>();
    for (const m of this.msgs) if (want.has(m.conversationId)) out.set(m.conversationId, m);
    return out;
  }
  async statsRows(f: { source?: string } = {}) {
    return [...this.convs.values()]
      .filter((c) => !f.source || c.source === f.source)
      .map((c) => ({
        id: c.id, brand: c.brand, reasonCode: c.reasonCode, language: c.language, status: c.status, outcome: c.outcome, needsHuman: c.needsHuman,
        mode: c.mode, leaseUntil: c.leaseUntil,
        source: c.source, attemptedAt: c.attemptedAt, startedAt: c.startedAt, firstContactAt: c.firstContactAt, resolvedAt: c.resolvedAt,
        sent: this.msgs.filter((m) => m.conversationId === c.id && (m.role === "agent" || m.role === "human") && m.meta.channel !== "voice").length,
        llmUsd: this.llm.filter((l) => l.conversationId === c.id).reduce((a, l) => a + l.costUsd, 0),
        calls: this.calls.filter((k) => k.conversationId === c.id).length,
        callsAnswered: this.calls.filter((k) => k.conversationId === c.id && k.answeredAt).length,
        voiceInr: this.calls.filter((k) => k.conversationId === c.id).reduce((a, k) => a + k.costInr, 0),
      }));
  }

  calls: CallRecord[] = [];
  async createCall(c: NewCall) {
    const rec: CallRecord = { id: randomUUID(), status: "ringing", answeredAt: null, endedAt: null, endReason: null, turns: 0, ttsChars: 0, sttSeconds: 0, costInr: 0, ...c };
    this.calls.push(rec);
    return { ...rec };
  }
  async updateCall(id: string, patch: Partial<Omit<CallRecord, "id" | "conversationId">>) {
    const c = this.calls.find((x) => x.id === id);
    if (!c) throw new Error(`no call ${id}`);
    Object.assign(c, patch);
    return { ...c };
  }
  async getCall(id: string) {
    const c = this.calls.find((x) => x.id === id);
    return c ? { ...c } : null;
  }
  async listCalls(conversationId: string) {
    return this.calls.filter((c) => c.conversationId === conversationId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((c) => ({ ...c }));
  }

  private brands = new Map<string, BrandRecord>();
  async listBrands() {
    return [...this.brands.values()];
  }
  async saveBrand(name: string, config: Record<string, unknown>, by: string) {
    const r: BrandRecord = { name, config: structuredClone(config), updatedAt: new Date(), updatedBy: by };
    this.brands.set(name, r);
    return r;
  }
  async brandNames() {
    return [...new Set([...this.convs.values()].map((c) => c.brand))];
  }

  async addTimeline(e: { awb: string; conversationId?: string | null; type: string; detail?: Record<string, unknown> }) {
    this.timeline.push({ id: this.seq++, awb: e.awb, conversationId: e.conversationId ?? null, type: e.type, detail: e.detail ?? {}, createdAt: new Date() });
  }
  async listTimeline(awb: string) {
    return this.timeline.filter((t) => t.awb === awb);
  }

  async insertWrite(w: Pick<WriteRecord, "conversationId" | "awb" | "action" | "payload" | "idemKey">) {
    const existing = this.writes.find((x) => x.idemKey === w.idemKey);
    if (existing) return { row: { ...existing }, created: false };
    const now = new Date();
    const row: WriteRecord = { id: randomUUID(), status: "pending", attempts: 0, response: null, error: null, createdAt: now, updatedAt: now, ...w };
    this.writes.push(row);
    return { row: { ...row }, created: true };
  }
  async updateWrite(id: string, patch: Partial<Pick<WriteRecord, "status" | "attempts" | "response" | "error">>) {
    const w = this.writes.find((x) => x.id === id);
    if (!w) throw new Error(`no write ${id}`);
    Object.assign(w, patch, { updatedAt: new Date() });
    return { ...w };
  }
  async listWrites(f: { awb?: string; status?: WriteStatus } = {}) {
    return this.writes.filter((w) => (!f.awb || w.awb === f.awb) && (!f.status || w.status === f.status)).map((w) => ({ ...w }));
  }

  async isSuppressed(phoneHash: string, awb?: string) {
    const awbs = this.suppressions.get(phoneHash);
    return !!awbs && (awb === undefined || awbs.has(awb));
  }
  async suppress(phoneHash: string, awb: string) {
    if (!this.suppressions.has(phoneHash)) this.suppressions.set(phoneHash, new Set());
    this.suppressions.get(phoneHash)!.add(awb);
  }

  async recordLlmCall(c: LlmCallRecord) {
    this.llm.push({ createdAt: new Date(), ...c });
  }
  async listLlmCalls() {
    return [...this.llm];
  }
  async llmSpendTotal() {
    return this.llm.reduce((a, c) => a + c.costUsd, 0);
  }

  withLock<T>(conversationId: string, fn: () => Promise<T>) {
    return this.mutex.run(conversationId, fn);
  }
}
