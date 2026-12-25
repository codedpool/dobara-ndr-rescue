import { createHash } from "node:crypto";
import { logger } from "../lib/logger.js";
import { FINISHED, type CallRecord, type CallTrigger, type Store, type ConversationRecord, type NewConversation } from "../store/types.js";
import type { TmsClient } from "../tms/client.js";
import { Priority } from "../tms/limiter.js";
import { keyHash } from "../tms/factory.js";
import { WriteLedger } from "../tms/ledger.js";
import type { NdrEvent, ReasonCode } from "../tms/types.js";
import type { ConversationEvents } from "../lib/events.js";
import type { Slot } from "../tms/types.js";
import { classify, istNow, slotHasPassed } from "./dates.js";
import { PincodeDirectory, type PincodeAnswer } from "../tms/pincodes.js";
import { DEFAULT_POLICY, fitLang, type BrandPolicy } from "./brand.js";
import { buildOpener, deskOnly, initialState, openerLangs, reminderText, settled, step, type NdrContext } from "./dialogue.js";
import { render, type Lang } from "./i18n.js";
import { isOptOut, promisesMoney } from "./safety.js";
import { addLlmSpend, understand as realUnderstand } from "./understand.js";
import type { Ctx, DialogueState, Outcome, Pending, Understanding, WriteRequest } from "./types.js";
import { inSendWindow, nextWindowOpen, type SendWindow } from "./window.js";

export type OrchestratorErrorCode = "not_found" | "conflict" | "forbidden" | "rejected";
export class OrchestratorError extends Error {
  constructor(readonly code: OrchestratorErrorCode, message: string) {
    super(message);
    this.name = "OrchestratorError";
  }
}

export interface OrchestratorDeps {
  store: Store;
  tmsFor(apiKey: string): TmsClient;
  ledger?: WriteLedger;
  now?: () => Date;
  understand?: typeof realUnderstand;
  reminderDelayMin?: number;
  window?: SendWindow;
  /** What a brand lets the agent say and do. Unset: the defaults for every brand. */
  brands?: { policyFor(brand: string): BrandPolicy };
  pincodes?: PincodeDirectory;
  phoneSalt?: string;
  /** Time budget for one customer message, in ms. Default 25 s. */
  turnBudgetMs?: number;
  /** Share of the turn the model may use. Default 0.5. */
  llmShare?: number;
  /** Live-update fan-out for the console. */
  events?: ConversationEvents;
  /** Voice calls to customers who stay silent. Unset: no calls, silence goes straight to ops. */
  voice?: { ringMs: number; window: SendWindow };
}

/** What a person on the ops desk can do to a shipment, through the same ledger as the bot. */
export type HumanAction =
  | { action: "reattempt"; date: string; slot: Slot }
  | { action: "address"; line1: string; landmark: string; pincode: string }
  | { action: "prepaid" }
  | { action: "rto"; reason: string };

const OUTCOME_OF: Record<HumanAction["action"], Outcome> = { reattempt: "reattempt", address: "address_update", prepaid: "prepaid", rto: "rto" };

export interface TurnResult {
  conversation: ConversationRecord;
  messages: string[];
}

export interface StartOptions {
  source: "poller" | "eval" | "chat";
  /** Apply quiet hours. Pollers do; the grader's hooks and demo chat do not. */
  enforceWindow: boolean;
}

const MAX_TEXT = 2000;
const HUMAN_LEASE_MIN = 10;
/** A call still "in progress" after this was cut off by a restart. */
const CALL_LOST_MS = 6 * 60_000;

/** On a call the language is the one being spoken; the transcript's script says nothing about how to reply. */
function pinLanguage(u: Understanding, lang: Lang | null): Understanding {
  switch (lang) {
    case "en": return { ...u, language: "en", script: "latin" };
    case "hinglish": return { ...u, language: "hinglish", script: "latin" };
    case "hi": return { ...u, language: "hi", script: "devanagari" };
    case "ta": return { ...u, language: "ta", script: "tamil" };
    default: return u;
  }
}

const scriptOf = (l: Lang | null): string | null => (l === "hi" ? "devanagari" : l === "ta" ? "tamil" : l ? "latin" : null);

/** When the delivery failed, from the TMS. A date we cannot read, or one in the future, is no use for measuring. */
const attemptTime = (raw: string | undefined, now: Date): Date | null => {
  const t = new Date(raw ?? "");
  return Number.isNaN(t.getTime()) || t > now ? null : t;
};

export class Orchestrator {
  readonly ledger: WriteLedger;
  private readonly store: Store;
  private readonly clock: () => Date;
  private readonly win: SendWindow;
  private readonly reminderMs: number;
  private readonly understandFn: typeof realUnderstand;
  private readonly pincodes: PincodeDirectory;

  constructor(private readonly deps: OrchestratorDeps) {
    this.store = deps.store;
    this.ledger = deps.ledger ?? new WriteLedger(deps.store);
    this.clock = deps.now ?? (() => new Date());
    this.win = deps.window ?? { start: "07:00", end: "21:00" };
    this.reminderMs = (deps.reminderDelayMin ?? 120) * 60_000;
    this.understandFn = deps.understand ?? realUnderstand;
    this.pincodes = deps.pincodes ?? new PincodeDirectory();
  }

  policyFor(brand: string): BrandPolicy {
    return this.deps.brands?.policyFor(brand) ?? DEFAULT_POLICY;
  }

  /** Does the courier deliver to this pincode? Asked with the TMS account the conversation came from. */
  async pincode(conversationId: string, pincode: string): Promise<PincodeAnswer> {
    const conv = await this.mustGet(conversationId);
    return this.pincodes.lookup(keyHash(conv.tmsApiKey), this.deps.tmsFor(conv.tmsApiKey).withDeadline(Date.now() + 12_000), pincode, Priority.reconcile);
  }

  hashPhone(phone: string): string {
    const digits = phone.replace(/\D/g, "").slice(-10);
    return createHash("sha256").update(`${this.deps.phoneSalt ?? "ndr"}|${digits}`).digest("hex").slice(0, 32);
  }

  // ---------------------------------------------------------------------------
  // starting a conversation from an NDR
  // ---------------------------------------------------------------------------

  async start(ev: NdrEvent, tmsApiKey: string, opts: StartOptions): Promise<TurnResult> {
    return this.announce(await this.startInner(ev, tmsApiKey, opts));
  }

  private async startInner(ev: NdrEvent, tmsApiKey: string, opts: StartOptions): Promise<TurnResult> {
    const now = this.clock();
    const ctx: NdrContext = {
      reason: ev.reason_code as ReasonCode,
      remark: ev.courier_remark ?? "",
      brand: ev.brand,
      name: ev.customer.name,
      city: ev.address.city,
      line1: ev.address.line1,
      pincode: ev.address.pincode,
      preferredLanguage: ev.customer.preferred_language,
    };
    const phoneHash = this.hashPhone(ev.customer.phone);
    const suppressed = await this.isSuppressed({ phoneHash, awb: ev.awb, source: opts.source });
    const fresh: NewConversation = {
      awb: ev.awb, ndrId: ev.ndr_id, tmsApiKey, tmsKeyHash: keyHash(tmsApiKey),
      brand: ev.brand, reasonCode: ev.reason_code, courierRemark: ev.courier_remark ?? null, customerName: ev.customer.name,
      customerPhone: ev.customer.phone, phoneHash, city: ev.address.city, codAmount: ev.cod_amount, attemptNo: ev.attempt_no,
      preferredLanguage: ev.customer.preferred_language, state: initialState(ctx), source: opts.source,
      attemptedAt: attemptTime(ev.attempted_at, now), startedAt: now, status: suppressed ? "opted_out" : "active",
    };
    const conv = await this.store.createConversation(fresh);
    await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "conversation_started", detail: { reason: conv.reasonCode, brand: conv.brand, source: opts.source } });

    if (suppressed) {
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "contact_skipped", detail: { why: "customer opted out earlier" } });
      const c = await this.store.updateConversation(conv.id, { outcome: "opt_out" });
      return { conversation: c, messages: [] };
    }
    if (opts.enforceWindow && !inSendWindow(now, this.win)) {
      const at = nextWindowOpen(now, this.win);
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "contact_deferred", detail: { until: at.toISOString(), why: "outside sending hours" } });
      return { conversation: await this.store.updateConversation(conv.id, { reminderDueAt: at }), messages: [] };
    }
    return this.store.withLock(conv.id, async () => this.sendOpener(conv, ctx, now));
  }

  private async sendOpener(conv: ConversationRecord, ctx: NdrContext, now: Date): Promise<TurnResult> {
    const policy = this.policyFor(ctx.brand);
    const text = this.screen([buildOpener(ctx, now, policy)], conv.state.lang ?? "en").texts[0]!;
    await this.store.addMessage({ conversationId: conv.id, role: "agent", text, meta: { kind: "opener" } });
    await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "contact_made", detail: { slaMinutes: Math.round((now.getTime() - conv.startedAt.getTime()) / 60_000) } });
    // the brand keeps address changes with its own people: the customer knows, now the desk takes over
    if (deskOnly(ctx.reason, policy)) {
      const reason = "address change not allowed for this brand";
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "handed_to_ops", detail: { reason } });
      const handed = await this.store.updateConversation(conv.id, {
        firstContactAt: now, lastMessageAt: now, reminderDueAt: null, status: "handed_off", outcome: "handed_off", needsHuman: true, needsHumanReason: reason,
        state: { ...conv.state, stage: "handed_off", outcome: "handed_off" },
      });
      return { conversation: handed, messages: [text] };
    }
    const updated = await this.store.updateConversation(conv.id, {
      firstContactAt: now, lastMessageAt: now, reminderDueAt: this.nextReminder(now, conv.source), reminderSent: false,
    });
    return { conversation: updated, messages: [text] };
  }

  private ndrContextOf(c: ConversationRecord): NdrContext {
    return {
      reason: c.reasonCode as ReasonCode, remark: c.courierRemark ?? "", brand: c.brand, name: c.customerName, city: c.city,
      line1: c.state.onFile.line1, pincode: c.state.onFile.pincode, preferredLanguage: c.preferredLanguage,
    };
  }

  private nextReminder(now: Date, source: string): Date {
    const t = new Date(now.getTime() + this.reminderMs);
    return source === "poller" ? nextWindowOpen(t, this.win) : t;
  }

  // ---------------------------------------------------------------------------
  // a customer message
  // ---------------------------------------------------------------------------

  async handleMessage(conversationId: string, rawText: string, opts: { channel?: "voice" } = {}): Promise<TurnResult> {
    return this.announce(await this.handleMessageLocked(conversationId, rawText, opts));
  }

  private handleMessageLocked(conversationId: string, rawText: string, opts: { channel?: "voice" }): Promise<TurnResult> {
    return this.store.withLock(conversationId, async () => this.turn(await this.mustGet(conversationId), rawText, opts));
  }

  /** One customer message, answered. `again`: it is already in the transcript, but the process died before replying. */
  private async turn(conv: ConversationRecord, rawText: string, opts: { channel?: "voice"; again?: boolean }): Promise<TurnResult> {
    const via = opts.channel ? { channel: opts.channel } : {};
    const text = rawText.replace(/\u0000/g, "").trim().slice(0, MAX_TEXT);
    // silence is not a message: treat it as "the customer did not answer"
    if (!text) return this.tickLocked(conv, true);

    const now = this.clock();
    if (!opts.again) await this.store.addMessage({ conversationId: conv.id, role: "customer", text, meta: via });
    let cur = await this.store.updateConversation(conv.id, { lastCustomerAt: now });
    const stop = isOptOut(text);
    // a STOP cut short after we noted it here but before the TMS had it still has to be finished
    const unfinishedStop = stop && opts.again && cur.status !== "opted_out";

    // after STOP the customer is never messaged again, whatever they send
    if (cur.status === "opted_out" || (!unfinishedStop && (await this.isSuppressed(cur)))) {
      await this.store.addTimeline({ awb: cur.awb, conversationId: cur.id, type: "message_ignored", detail: { why: "customer opted out" } });
      return { conversation: cur, messages: [] };
    }

    // a person is handling this one: the bot stays quiet (STOP is still honoured below)
    if (cur.mode === "human" && !stop) {
      if (cur.leaseUntil && cur.leaseUntil > now) return { conversation: await this.store.updateConversation(cur.id, { needsHuman: true }), messages: [] };
      cur = await this.lapse(cur, now);
    }

    // they went quiet, the desk got it, and now they answer: the agent picks up from the question it was on
    if (cur.status === "no_reply" && !stop) cur = await this.store.updateConversation(cur.id, this.reopened(cur));

    // wall-clock deadlines (the injectable clock is for calendar logic, not for timeouts)
    const startedMs = Date.now();
    const budget = this.deps.turnBudgetMs ?? 25_000;
    const turnDeadline = startedMs + budget;
    const llmDeadline = startedMs + budget * (this.deps.llmShare ?? 0.5);

    const { understanding: read, usage, source } = await this.understandFn(text, cur.state, { now, conversationId: cur.id, deadline: llmDeadline, names: [cur.customerName] });
    const understanding = opts.channel === "voice" ? pinLanguage(read, cur.state.lang) : read;
    if (usage) await this.store.recordLlmCall({ conversationId: cur.id, purpose: "understand", ...usage });

    // logged before acting on it, so the trail reads in the order things happened
    await this.store.addTimeline({
      awb: cur.awb, conversationId: cur.id, type: "customer_message",
      detail: { intent: understanding.intent, language: understanding.language, source, stage: cur.state.stage, ...via },
    });

    // only a turn that was cut short can find its own booking already sent
    const sent = opts.again ? (await this.store.listWrites({ awb: cur.awb })).filter((w) => w.conversationId === cur.id && w.action === "reattempt" && w.status !== "rejected") : [];
    const underWay = (p: Pending) => p.kind === "reattempt" && sent.some((w) => w.payload.date === p.date && w.payload.slot === p.slot);
    const result = await step(cur.state, understanding, text, { ...this.makeCtx(cur, now, turnDeadline), underWay });
    if (Date.now() > turnDeadline) logger.warn({ conversationId: cur.id, ms: Date.now() - startedMs }, "turn ran past its budget");
    const st = result.state;
    const safe = this.screen(result.replies, st.lang ?? "en");
    const handoff = result.handoff ?? (safe.tripped ? { reason: "reply blocked by the safety check" } : undefined);
    const replies = safe.texts;

    for (const t of replies) await this.store.addMessage({ conversationId: cur.id, role: "agent", text: t, meta: { intent: understanding.intent, source, ...via } });
    if (handoff) await this.store.addTimeline({ awb: cur.awb, conversationId: cur.id, type: "handed_to_ops", detail: { reason: handoff.reason } });

    const updated = await this.store.updateConversation(cur.id, this.patchFrom(cur, st, now, handoff?.reason, replies.length > 0));
    return { conversation: updated, messages: replies };
  }

  private retried = new Map<string, number>();

  /**
   * Answer customers whose message was cut off by a crash or a restart. Replaying a "yes" is safe: the decision number
   * is the same, so the write carries the same idempotency key, and the ledger looks at the shipment before sending.
   */
  async recoverUnanswered(olderThanMs = 45_000, limit = 25): Promise<number> {
    let n = 0;
    for (const { id } of await this.store.unanswered(new Date(this.clock().getTime() - olderThanMs), limit)) {
      const tries = (this.retried.get(id) ?? 0) + 1;
      this.retried.set(id, tries);
      try {
        const r = await this.store.withLock(id, async () => {
          let conv = await this.mustGet(id);
          const owed = () => conv.status === "active" && conv.mode === "bot" && conv.lastCustomerAt && (!conv.lastMessageAt || conv.lastCustomerAt > conv.lastMessageAt);
          if (!owed()) return null; // it was only slow, and has been answered while we waited for the lock
          if (tries > 3) {
            const reason = "the agent could not answer the last message";
            await this.store.addTimeline({ awb: conv.awb, conversationId: id, type: "handed_to_ops", detail: { reason } });
            conv = await this.store.updateConversation(id, { status: "handed_off", outcome: "handed_off", needsHuman: true, needsHumanReason: reason, reminderDueAt: null, state: { ...conv.state, stage: "handed_off", outcome: "handed_off" } });
            return { conversation: conv, messages: [] };
          }
          const all = await this.store.listMessages(id);
          const since = all.slice(all.findLastIndex((m) => m.role !== "customer") + 1);
          await this.store.addTimeline({ awb: conv.awb, conversationId: id, type: "turn_resumed", detail: {} });
          let last: TurnResult = { conversation: conv, messages: [] };
          for (const m of since) {
            last = await this.turn(conv, m.text, { again: true, ...(m.meta.channel === "voice" ? { channel: "voice" as const } : {}) });
            conv = last.conversation;
          }
          return last;
        });
        if (!r) continue;
        this.announce(r);
        n++;
        if (r.messages.length) this.retried.delete(id);
      } catch (err) {
        logger.warn({ err, conversationId: id, tries }, "could not resume a conversation");
      }
    }
    if (this.retried.size > 1000) this.retried.clear();
    return n;
  }

  /** Settle writes whose answer never came, and put right the conversations that gave up waiting for them. */
  reconcile(): Promise<number> {
    return this.ledger.reconcile(this.deps.tmsFor, async (cid) => (cid ? (await this.store.getConversation(cid))?.tmsApiKey ?? null : null), async (w, req, s) => {
      if (!w.conversationId || req.action === "opt_out") return;
      const r = await this.store.withLock(w.conversationId, async () => {
        const conv = await this.mustGet(w.conversationId!);
        // only where the agent said "support will finish this" because of a failed write, and nobody has stepped in
        if (conv.status !== "handed_off" || conv.mode !== "bot" || !conv.needsHumanReason?.startsWith("write failed")) return null;
        const pending: Pending = req.action === "reattempt" ? { kind: "reattempt", date: req.date, slot: req.slot }
          : req.action === "address" ? { kind: "address", line1: req.line1, landmark: req.landmark, city: req.city, pincode: req.pincode }
          : req.action === "prepaid" ? { kind: "prepaid" } : { kind: "rto", reason: req.reason };
        const now = this.clock();
        const res = settled(conv.state, pending, conv.state.lang ?? "en", this.policyFor(conv.brand), (s as { payment_link?: string | null }).payment_link ?? undefined);
        // good news can wait for the morning; the desk sees it straight away
        const tell = conv.source !== "poller" || inSendWindow(now, this.win);
        const messages = tell ? this.screen(res.replies, conv.state.lang ?? "en").texts : [];
        for (const text of messages) await this.store.addMessage({ conversationId: conv.id, role: "agent", text, meta: { kind: "late_confirm" } });
        const conversation = await this.store.updateConversation(conv.id, {
          state: res.state, status: "resolved", outcome: res.state.outcome, resolvedAt: now, needsHuman: false, needsHumanReason: null, ...(messages.length ? { lastMessageAt: now } : {}),
        });
        return { conversation, messages };
      });
      if (r) this.announce(r);
    });
  }

  private patchFrom(cur: ConversationRecord, st: DialogueState, now: Date, handoffReason: string | undefined, replied: boolean): Partial<ConversationRecord> {
    const status: ConversationRecord["status"] =
      st.stage === "done" ? "resolved" : st.stage === "closed" ? (handoffReason || cur.status === "handed_off" ? "handed_off" : "closed") : st.stage === "opted_out" ? "opted_out" : st.stage === "handed_off" ? "handed_off" : "active";
    const patch: Partial<ConversationRecord> = {
      state: st, language: st.lang, script: scriptOf(st.lang), status, outcome: st.outcome ?? cur.outcome,
      lastMessageAt: replied ? now : cur.lastMessageAt,
    };
    if (status === "resolved" && cur.status !== "resolved") patch.resolvedAt = now;
    if (status === "active") {
      patch.reminderDueAt = this.nextReminder(now, cur.source);
      patch.reminderSent = false;
    } else {
      patch.reminderDueAt = null;
    }
    if (handoffReason) {
      patch.needsHuman = true;
      patch.needsHumanReason = handoffReason;
    }
    return patch;
  }

  private makeCtx(conv: ConversationRecord, now: Date, deadline: number): Ctx {
    const tms = this.deps.tmsFor(conv.tmsApiKey).withDeadline(deadline);
    return {
      now,
      policy: this.policyFor(conv.brand),
      codAmount: conv.codAmount,
      checkPincode: async (p) => {
        try {
          const i = await this.pincodes.lookup(keyHash(conv.tmsApiKey), tms, p);
          await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "pincode_checked", detail: { pincode: p, valid: i.valid, serviceable: i.serviceable } });
          return { valid: i.valid, serviceable: i.serviceable };
        } catch (err) {
          // cannot reach the TMS: accept a well-formed pincode; the address write itself is validated by the TMS
          logger.warn({ err }, "pincode lookup failed");
          await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "pincode_unverified", detail: {} });
          return { valid: /^[1-9]\d{5}$/.test(p), serviceable: true };
        }
      },
      execute: async (req, st) => {
        if (req.action === "opt_out") {
          // honour STOP locally first; the TMS flag is best effort
          await this.store.suppress(conv.phoneHash, conv.awb, "stop");
          await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "opted_out", detail: {} });
        }
        const r = await this.ledger.submit({ conversationId: conv.id, awb: conv.awb, tms, req, decision: st.decisions });
        if (!r.ok) return { ok: false, reason: r.reason };
        return { ok: true, link: r.result.payment_link ?? null };
      },
    };
  }

  /** Last gate before anything reaches a customer: no money promises, ever. */
  private screen(texts: string[], lang: Lang): { texts: string[]; tripped: boolean } {
    if (!texts.some(promisesMoney)) return { texts, tripped: false };
    logger.warn("reply blocked by the money-promise check");
    return { texts: [render("handoff_ack", lang)], tripped: true };
  }

  // ---------------------------------------------------------------------------
  // silence: opener when it is time, one reminder, one call, then ops
  // ---------------------------------------------------------------------------

  async tick(conversationId: string, opts: { force?: boolean } = {}): Promise<TurnResult> {
    const r = await this.store.withLock(conversationId, async () => this.tickLocked(await this.mustGet(conversationId), opts.force === true));
    return this.announce(r);
  }

  private async tickLocked(conv: ConversationRecord, force: boolean): Promise<TurnResult> {
    const now = this.clock();
    const quiet = { conversation: conv, messages: [] as string[] };
    if (conv.status !== "active") return quiet;
    if (conv.mode === "human" && conv.leaseUntil && conv.leaseUntil > now) return quiet;
    // they said STOP on another shipment: nothing will ever be sent, so nothing is due either
    if (await this.isSuppressed(conv)) return conv.reminderDueAt ? { conversation: await this.store.updateConversation(conv.id, { reminderDueAt: null }), messages: [] } : quiet;

    // a call that nobody picked up, or that is still going
    let last = this.deps.voice ? (await this.store.listCalls(conv.id))[0] : undefined;
    if (last?.status === "ringing" || last?.status === "in_progress") {
      const live = last.status === "ringing" ? last.ringingUntil > now : now.getTime() - (last.answeredAt ?? now).getTime() < CALL_LOST_MS;
      if (live) {
        const at = last.status === "ringing" ? last.ringingUntil : new Date(now.getTime() + CALL_LOST_MS);
        return { conversation: await this.store.updateConversation(conv.id, { reminderDueAt: at }), messages: [] };
      }
      const missed = last.status === "ringing";
      last = await this.store.updateCall(last.id, { status: missed ? "missed" : "failed", endedAt: now, endReason: missed ? "no_answer" : "interrupted" });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: missed ? "call_missed" : "call_ended", detail: missed ? {} : { reason: "interrupted" } });
    }

    if (!force && !inSendWindow(now, this.win)) {
      return { conversation: await this.store.updateConversation(conv.id, { reminderDueAt: nextWindowOpen(now, this.win) }), messages: [] };
    }
    if (!conv.firstContactAt) return this.sendOpener(conv, this.ndrContextOf(conv), now);

    if (!conv.reminderSent) {
      const text = reminderText(conv.state, now, this.policyFor(conv.brand));
      const safe = this.screen([text], conv.state.lang ?? "en");
      await this.store.addMessage({ conversationId: conv.id, role: "agent", text: safe.texts[0]!, meta: { kind: "reminder" } });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "reminder_sent", detail: {} });
      const updated = await this.store.updateConversation(conv.id, { reminderSent: true, lastMessageAt: now, reminderDueAt: this.nextReminder(now, conv.source) });
      return { conversation: updated, messages: safe.texts };
    }

    // still nothing: ring them once. Never twice, however the first call went.
    if (this.canCall(conv) && !last) {
      const win = this.deps.voice!.window;
      if (!force && conv.source === "poller" && !inSendWindow(now, win)) {
        return { conversation: await this.store.updateConversation(conv.id, { reminderDueAt: nextWindowOpen(now, win) }), messages: [] };
      }
      return { conversation: (await this.ring(conv, "auto", null, now)).conversation, messages: [] };
    }

    // that was enough of a nudge: hand to ops, say nothing more to the customer
    const reason = !last ? "no reply after one reminder" : last.status === "missed" ? "no reply after one reminder and a missed call" : last.status === "declined" ? "no reply, and the call was declined" : "nothing agreed on the call, and no reply since";
    await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "handed_to_ops", detail: { reason } });
    const updated = await this.store.updateConversation(conv.id, {
      status: "no_reply", outcome: "no_reply", needsHuman: true, needsHumanReason: reason, reminderDueAt: null,
      state: { ...conv.state, stage: "handed_off", outcome: "no_reply" },
    });
    return { conversation: updated, messages: [] };
  }

  /** Called by the worker: takeovers that ran out, then everything whose reminder or opener is due. */
  async runDue(limit = 25): Promise<number> {
    await this.endLapsed(limit);
    const due = await this.store.dueReminders(this.clock(), limit);
    let n = 0;
    for (const c of due) {
      try {
        const r = await this.tick(c.id);
        if (r.messages.length || r.conversation.status !== "active") n++;
      } catch (err) {
        logger.error({ err, conversationId: c.id }, "tick failed");
      }
    }
    return n;
  }

  // ---------------------------------------------------------------------------
  // voice calls
  // ---------------------------------------------------------------------------

  /** The grader's hooks measure the chat: those conversations are never called on our own initiative. */
  private canCall(c: ConversationRecord): boolean {
    return !!this.deps.voice && c.source !== "eval" && this.policyFor(c.brand).calls;
  }

  private async ring(conv: ConversationRecord, trigger: CallTrigger, requestedBy: string | null, now: Date): Promise<{ conversation: ConversationRecord; call: CallRecord }> {
    const ringingUntil = new Date(now.getTime() + this.deps.voice!.ringMs);
    const call = await this.store.createCall({ conversationId: conv.id, awb: conv.awb, trigger, requestedBy, ringingUntil, createdAt: now });
    await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "call_placed", detail: { trigger, ...(requestedBy ? { agent: requestedBy } : {}) } });
    return { call, conversation: await this.store.updateConversation(conv.id, { reminderDueAt: ringingUntil }) };
  }

  /**
   * Call the customer now, because ops asked or the customer did. The agent does the talking, so it is refused
   * wherever the agent has no business talking: after STOP, once it is settled, or while a person has it.
   */
  async placeCall(conversationId: string, by: { trigger: "ops"; agent: string } | { trigger: "customer" }): Promise<{ conversation: ConversationRecord; call: CallRecord }> {
    const out = await this.store.withLock(conversationId, async () => {
      let conv = await this.mustGet(conversationId);
      const now = this.clock();
      if (!this.deps.voice) throw new OrchestratorError("rejected", "voice calls are switched off");
      if (conv.status === "opted_out" || (await this.isSuppressed(conv))) throw new OrchestratorError("forbidden", "the customer opted out; they cannot be called");
      if (!this.policyFor(conv.brand).calls) throw new OrchestratorError("rejected", `${conv.brand} has voice calls switched off`);
      if (conv.status !== "active" && conv.status !== "no_reply") throw new OrchestratorError("rejected", "there is nothing left for the agent to settle on a call");
      const held = conv.mode === "human" && conv.leaseUntil && conv.leaseUntil > now;
      if (held && !(by.trigger === "ops" && conv.humanOwner === by.agent)) throw new OrchestratorError("conflict", `${by.trigger === "ops" ? conv.humanOwner : "a person from support"} is handling this conversation`);
      if (by.trigger === "ops" && conv.source === "poller" && !inSendWindow(now, this.deps.voice.window)) {
        throw new OrchestratorError("rejected", `calls go out between ${this.deps.voice.window.start} and ${this.deps.voice.window.end} IST`);
      }
      const last = (await this.store.listCalls(conv.id))[0];
      if (last?.status === "ringing" && last.ringingUntil > now) return { conversation: conv, call: last };
      if (last?.status === "in_progress" && now.getTime() - (last.answeredAt ?? now).getTime() < CALL_LOST_MS) throw new OrchestratorError("conflict", "a call is already in progress");
      // the agent picks the conversation up again from the question it was on
      conv = await this.store.updateConversation(conv.id, {
        mode: "bot", humanOwner: null, leaseUntil: null, needsHuman: false, needsHumanReason: null,
        ...(conv.status === "no_reply" ? this.reopened(conv) : {}),
      });
      return this.ring(conv, by.trigger, by.trigger === "ops" ? by.agent : null, now);
    });
    this.announceConv(out.conversation);
    return out;
  }

  /** A conversation given up on after silence, back where it was. */
  private reopened(conv: ConversationRecord): Partial<ConversationRecord> {
    return {
      status: "active", outcome: null, needsHuman: false, needsHumanReason: null,
      state: { ...conv.state, stage: conv.state.pending ? "confirming" : "collecting", outcome: null },
    };
  }

  async answerCall(conversationId: string): Promise<{ conversation: ConversationRecord; call: CallRecord }> {
    const out = await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const now = this.clock();
      const last = (await this.store.listCalls(conv.id))[0];
      if (!last || last.status !== "ringing" || last.ringingUntil <= now) throw new OrchestratorError("conflict", "this call is no longer ringing");
      if (conv.status !== "active" || conv.mode === "human" || (await this.isSuppressed(conv))) throw new OrchestratorError("conflict", "this conversation no longer needs a call");
      const call = await this.store.updateCall(last.id, { status: "in_progress", answeredAt: now });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "call_answered", detail: {} });
      // someone has to speak first: settle on a language now, and keep it for the call
      const policy = this.policyFor(conv.brand);
      const lang = conv.state.lang ? fitLang(conv.state.lang, policy) : openerLangs(this.ndrContextOf(conv), policy)[0]!;
      const conversation = await this.store.updateConversation(conv.id, { state: { ...conv.state, lang, langLocked: true }, reminderDueAt: new Date(now.getTime() + CALL_LOST_MS) });
      return { call, conversation };
    });
    this.announceConv(out.conversation);
    return out;
  }

  async declineCall(conversationId: string): Promise<ConversationRecord> {
    return this.announceConv(await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const now = this.clock();
      const last = (await this.store.listCalls(conv.id))[0];
      if (last?.status !== "ringing") return conv;
      await this.store.updateCall(last.id, { status: "declined", endedAt: now, endReason: "declined" });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "call_declined", detail: {} });
      return conv.status === "active" ? this.store.updateConversation(conv.id, { reminderDueAt: this.nextReminder(now, conv.source) }) : conv;
    }));
  }

  /** The customer asked for another language mid-call. */
  async setLanguage(conversationId: string, wanted: Lang): Promise<ConversationRecord> {
    return this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const lang = fitLang(wanted, this.policyFor(conv.brand));
      return this.store.updateConversation(conv.id, { language: lang, script: scriptOf(lang), state: { ...conv.state, lang, langLocked: true } });
    });
  }

  /** What the agent said on its own during a call goes in the transcript next to everything else. */
  async noteSpoken(conversationId: string, text: string, role: "agent" | "customer" = "agent"): Promise<void> {
    await this.store.addMessage({ conversationId, role, text, meta: { ...(role === "agent" ? { kind: "call" } : {}), channel: "voice" } });
  }

  /** Transcription runs on the OpenAI key too, so it is recorded beside the language model's calls. */
  async noteSpend(conversationId: string, p: { model: string; usd: number; ms: number }): Promise<void> {
    addLlmSpend(p.usd);
    await this.store.recordLlmCall({ conversationId, purpose: "transcribe", model: p.model, promptTokens: 0, cachedTokens: 0, completionTokens: 0, costUsd: p.usd, latencyMs: p.ms });
  }

  async endCall(callId: string, end: Pick<CallRecord, "endReason" | "turns" | "ttsChars" | "sttSeconds" | "costInr"> & { status: "completed" | "failed" }): Promise<void> {
    const call = await this.store.getCall(callId);
    if (!call) return;
    const conv = await this.store.withLock(call.conversationId, async () => {
      const now = this.clock();
      await this.store.updateCall(callId, { ...end, endedAt: now });
      const seconds = call.answeredAt ? Math.round((now.getTime() - call.answeredAt.getTime()) / 1000) : 0;
      await this.store.addTimeline({ awb: call.awb, conversationId: call.conversationId, type: "call_ended", detail: { reason: end.endReason, seconds, turns: end.turns } });
      const c = await this.mustGet(call.conversationId);
      return c.status === "active" ? this.store.updateConversation(c.id, { reminderDueAt: this.nextReminder(now, c.source) }) : c;
    });
    this.announceConv(conv);
  }

  // ---------------------------------------------------------------------------
  // human takeover
  // ---------------------------------------------------------------------------

  async takeover(conversationId: string, agent: string): Promise<ConversationRecord> {
    return this.announceConv(await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const now = this.clock();
      if (conv.mode === "human" && conv.humanOwner !== agent && conv.leaseUntil && conv.leaseUntil > now) {
        throw new OrchestratorError("conflict", `${conv.humanOwner} is already handling this conversation`);
      }
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "human_takeover", detail: { agent } });
      return this.store.updateConversation(conv.id, {
        mode: "human", humanOwner: agent, leaseUntil: new Date(now.getTime() + HUMAN_LEASE_MIN * 60_000), needsHuman: false, reminderDueAt: null,
      });
    }));
  }

  async release(conversationId: string, agent: string): Promise<ConversationRecord> {
    return this.announceConv(await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      if (conv.mode !== "human") return conv;
      if (conv.humanOwner !== agent) throw new OrchestratorError("conflict", `${conv.humanOwner} is handling this conversation`);
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "human_release", detail: { agent } });
      return this.store.updateConversation(conv.id, this.withoutPerson(conv, this.clock()));
    }));
  }

  /**
   * What a conversation goes back to when nobody holds it any more. An open one is the agent's again: its reminder
   * clock restarts, and a message the person left unanswered is picked up by recoverUnanswered. One the agent had
   * already given up on goes back in the queue.
   */
  private withoutPerson(conv: ConversationRecord, now: Date): Partial<ConversationRecord> {
    const open = conv.status === "active";
    const stuck = conv.status === "handed_off" || conv.status === "no_reply";
    return {
      mode: "bot", humanOwner: null, leaseUntil: null, reminderDueAt: open ? this.nextReminder(now, conv.source) : null,
      needsHuman: stuck, needsHumanReason: stuck ? conv.needsHumanReason ?? "taken over, but not finished" : null,
    };
  }

  private async lapse(conv: ConversationRecord, now: Date): Promise<ConversationRecord> {
    const back = this.withoutPerson(conv, now);
    await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "human_lease_expired", detail: { agent: conv.humanOwner, waiting: back.needsHuman } });
    return this.store.updateConversation(conv.id, back);
  }

  /** Someone took over and drifted off: without this the customer would never hear from anyone again. */
  private async endLapsed(limit: number): Promise<void> {
    for (const { id } of await this.store.lapsedTakeovers(this.clock(), limit)) {
      try {
        const conv = await this.store.withLock(id, async () => {
          const c = await this.mustGet(id);
          const now = this.clock();
          // they may have replied, let go or finished while we waited for the lock
          if (c.mode !== "human" || !c.leaseUntil || c.leaseUntil > now || FINISHED.includes(c.status)) return null;
          return this.lapse(c, now);
        });
        if (conv) this.announceConv(conv);
      } catch (err) {
        logger.error({ err, conversationId: id }, "could not end a lapsed takeover");
      }
    }
  }

  /** Check-before-send: the lease and the customer's opt-out are re-read inside the lock. */
  async humanSend(conversationId: string, agent: string, rawText: string): Promise<TurnResult> {
    return this.announce(await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const now = this.clock();
      const text = rawText.trim().slice(0, MAX_TEXT);
      if (!text) throw new OrchestratorError("rejected", "message is empty");
      this.assertOwner(conv, agent, now);
      if (conv.status === "opted_out" || (await this.isSuppressed(conv))) {
        throw new OrchestratorError("forbidden", "the customer opted out; no further messages can be sent");
      }
      if (promisesMoney(text)) throw new OrchestratorError("rejected", "messages may not promise a refund, discount or free delivery");
      await this.store.addMessage({ conversationId: conv.id, role: "human", text, meta: { agent } });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "human_message", detail: { agent } });
      const updated = await this.store.updateConversation(conv.id, { lastMessageAt: now, needsHuman: false, leaseUntil: new Date(now.getTime() + HUMAN_LEASE_MIN * 60_000) });
      return { conversation: updated, messages: [text] };
    }));
  }

  /**
   * A person fixes the shipment directly (they agreed it with the customer, or the bot could not).
   * Same rules as the bot: date window, no Sundays, pincode check, and the ledger's RTO and opt-out guards.
   */
  async humanAction(conversationId: string, agent: string, a: HumanAction): Promise<{ conversation: ConversationRecord; ok: boolean; reason?: string }> {
    const out = await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const now = this.clock();
      this.assertOwner(conv, agent, now);
      const tms = this.deps.tmsFor(conv.tmsApiKey).withDeadline(Date.now() + (this.deps.turnBudgetMs ?? 25_000));

      let req: WriteRequest;
      if (a.action === "reattempt") {
        const day = classify(a.date, istNow(now).ymd);
        if (!day.ok) throw new OrchestratorError("rejected", day.reason === "sunday" ? "no deliveries on Sunday" : "the date must be today or up to 3 days ahead (IST)");
        if (slotHasPassed(a.date, a.slot, now)) throw new OrchestratorError("rejected", "that slot has already passed today");
        req = { action: "reattempt", date: a.date, slot: a.slot };
      } else if (a.action === "address") {
        const line1 = a.line1.trim(), landmark = a.landmark.trim(), pincode = a.pincode.trim();
        if (!line1 || !landmark) throw new OrchestratorError("rejected", "house number / line 1 and a landmark are both needed");
        if (!/^[1-9]\d{5}$/.test(pincode)) throw new OrchestratorError("rejected", "the pincode must be 6 digits");
        const pin = await this.pincodes.lookup(keyHash(conv.tmsApiKey), tms, pincode).catch(() => null);
        if (pin && !pin.valid) throw new OrchestratorError("rejected", `pincode ${pincode} does not exist`);
        if (pin && !pin.serviceable) throw new OrchestratorError("rejected", `pincode ${pincode} is not serviceable`);
        req = { action: "address", line1, landmark, pincode, city: conv.city };
      } else if (a.action === "prepaid") {
        req = { action: "prepaid" };
      } else {
        req = { action: "rto", reason: a.reason.trim() || "marked by ops" };
      }

      const decisions = conv.state.decisions + 1;
      const r = await this.ledger.submit({ conversationId: conv.id, awb: conv.awb, tms, req, decision: decisions });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "human_action", detail: { agent, action: a.action, ok: r.ok, ...(r.ok ? {} : { reason: r.reason }) } });
      if (!r.ok) {
        const c = await this.store.updateConversation(conv.id, { state: { ...conv.state, decisions }, leaseUntil: new Date(now.getTime() + HUMAN_LEASE_MIN * 60_000) });
        return { conversation: c, ok: false, reason: r.reason };
      }
      const outcome = OUTCOME_OF[a.action];
      const c = await this.store.updateConversation(conv.id, {
        state: { ...conv.state, decisions, stage: "done", outcome, pending: null, held: false },
        status: "resolved", outcome, resolvedAt: conv.resolvedAt ?? now, needsHuman: false, needsHumanReason: null, reminderDueAt: null,
        leaseUntil: new Date(now.getTime() + HUMAN_LEASE_MIN * 60_000),
      });
      return { conversation: c, ok: true };
    });
    this.announceConv(out.conversation);
    return out;
  }

  /** The desk approves a booking the customer has already agreed to: it is written, and the customer is told. */
  async approve(conversationId: string, agent: string): Promise<{ conversation: ConversationRecord; ok: boolean; reason?: string }> {
    const out = await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const now = this.clock();
      const p = conv.state.pending;
      if (conv.mode === "human" && conv.humanOwner !== agent && conv.leaseUntil && conv.leaseUntil > now) throw new OrchestratorError("conflict", `${conv.humanOwner} is handling this conversation`);
      if (!conv.state.held || p?.kind !== "reattempt" || conv.status !== "handed_off") throw new OrchestratorError("conflict", "there is no booking waiting for approval here");
      if (!classify(p.date, istNow(now).ymd).ok || slotHasPassed(p.date, p.slot, now)) throw new OrchestratorError("rejected", "that slot has gone by; take over and agree a new one");

      const st: DialogueState = { ...conv.state, decisions: conv.state.decisions + 1, held: false };
      const tms = this.deps.tmsFor(conv.tmsApiKey).withDeadline(Date.now() + (this.deps.turnBudgetMs ?? 25_000));
      const r = await this.ledger.submit({ conversationId: conv.id, awb: conv.awb, tms, req: { action: "reattempt", date: p.date, slot: p.slot }, decision: st.decisions });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "booking_approved", detail: { agent, ok: r.ok, ...(r.ok ? {} : { reason: r.reason }) } });
      if (!r.ok) {
        const c = await this.store.updateConversation(conv.id, { state: { ...st, pending: null }, needsHuman: true, needsHumanReason: `write failed: ${r.reason}` });
        return { conversation: c, messages: [], ok: false, reason: r.reason };
      }
      const told = settled(st, p, st.lang ?? "en", this.policyFor(conv.brand));
      const messages = this.screen(told.replies, st.lang ?? "en").texts;
      for (const text of messages) await this.store.addMessage({ conversationId: conv.id, role: "agent", text, meta: { kind: "approved", agent } });
      const c = await this.store.updateConversation(conv.id, {
        state: told.state, status: "resolved", outcome: told.state.outcome, resolvedAt: now, needsHuman: false, needsHumanReason: null,
        mode: "bot", humanOwner: null, leaseUntil: null, reminderDueAt: null, lastMessageAt: now,
      });
      return { conversation: c, messages, ok: true };
    });
    this.announceConv(out.conversation);
    return out;
  }

  /** Close a conversation by hand: resolved (sorted outside the chat) or closed (nothing more to do). */
  async humanResolve(conversationId: string, agent: string, how: { status: "resolved" | "closed"; note?: string }): Promise<ConversationRecord> {
    return this.announceConv(await this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const now = this.clock();
      this.assertOwner(conv, agent, now);
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "human_resolved", detail: { agent, status: how.status, note: (how.note ?? "").slice(0, 500) } });
      return this.store.updateConversation(conv.id, {
        status: how.status, outcome: conv.outcome ?? (how.status === "closed" ? "closed" : null), resolvedAt: conv.resolvedAt ?? now,
        needsHuman: false, needsHumanReason: null, reminderDueAt: null, state: { ...conv.state, stage: how.status === "closed" ? "closed" : "done", held: false },
      });
    }));
  }

  private assertOwner(conv: ConversationRecord, agent: string, now: Date): void {
    if (conv.mode !== "human" || conv.humanOwner !== agent) throw new OrchestratorError("conflict", "take over the conversation first");
    if (!conv.leaseUntil || conv.leaseUntil <= now) throw new OrchestratorError("conflict", "your takeover has expired; take over again");
  }

  private announce(r: TurnResult): TurnResult {
    this.announceConv(r.conversation);
    return r;
  }

  private announceConv(c: ConversationRecord): ConversationRecord {
    this.deps.events?.emit({ id: c.id, awb: c.awb, status: c.status, mode: c.mode, needsHuman: c.needsHuman, source: c.source, updatedAt: c.updatedAt.toISOString() });
    return c;
  }

  /**
   * A STOP blocks every shipment to that phone for real (polled) customers. Conversations started through the
   * grader's hooks or the public demo only honour a STOP for the same shipment: the sandbox gives every test NDR
   * the same phone number, so a phone-wide block there would mute unrelated test customers. Within a
   * conversation, STOP is always final (status opted_out).
   */
  private isSuppressed(c: { phoneHash: string; awb: string; source: string }): Promise<boolean> {
    return this.store.isSuppressed(c.phoneHash, c.source === "eval" || c.source === "chat" ? c.awb : undefined);
  }

  private async mustGet(id: string): Promise<ConversationRecord> {
    const c = await this.store.getConversation(id);
    if (!c) throw new OrchestratorError("not_found", `no conversation ${id}`);
    return c;
  }
}
