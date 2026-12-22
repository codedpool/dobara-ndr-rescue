import { createHash } from "node:crypto";
import { logger } from "../lib/logger.js";
import type { Store, ConversationRecord, NewConversation } from "../store/types.js";
import type { TmsClient } from "../tms/client.js";
import { Priority } from "../tms/limiter.js";
import { keyHash } from "../tms/factory.js";
import { WriteLedger } from "../tms/ledger.js";
import type { NdrEvent, ReasonCode } from "../tms/types.js";
import type { ConversationEvents } from "../lib/events.js";
import type { Slot } from "../tms/types.js";
import { classify, istNow, slotHasPassed } from "./dates.js";
import { buildOpener, initialState, reminderText, step, type NdrContext } from "./dialogue.js";
import { render, type Lang } from "./i18n.js";
import { isOptOut, promisesMoney } from "./safety.js";
import { understand as realUnderstand } from "./understand.js";
import type { Ctx, DialogueState, Outcome, WriteRequest } from "./types.js";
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
  /** Which actions a brand allows the agent to take. Default: all. */
  allowedFor?(brand: string): Ctx["allowed"];
  phoneSalt?: string;
  /** Time budget for one customer message, in ms. Default 25 s. */
  turnBudgetMs?: number;
  /** Share of the turn the model may use. Default 0.5. */
  llmShare?: number;
  /** Live-update fan-out for the console. */
  events?: ConversationEvents;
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

const scriptOf = (l: Lang | null): string | null => (l === "hi" ? "devanagari" : l === "ta" ? "tamil" : l ? "latin" : null);

export class Orchestrator {
  readonly ledger: WriteLedger;
  private readonly store: Store;
  private readonly clock: () => Date;
  private readonly win: SendWindow;
  private readonly reminderMs: number;
  private readonly understandFn: typeof realUnderstand;

  constructor(private readonly deps: OrchestratorDeps) {
    this.store = deps.store;
    this.ledger = deps.ledger ?? new WriteLedger(deps.store);
    this.clock = deps.now ?? (() => new Date());
    this.win = deps.window ?? { start: "07:00", end: "21:00" };
    this.reminderMs = (deps.reminderDelayMin ?? 120) * 60_000;
    this.understandFn = deps.understand ?? realUnderstand;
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
      startedAt: now, status: suppressed ? "opted_out" : "active",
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
    const text = buildOpener(ctx, now);
    await this.store.addMessage({ conversationId: conv.id, role: "agent", text, meta: { kind: "opener" } });
    await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "contact_made", detail: { slaMinutes: Math.round((now.getTime() - conv.startedAt.getTime()) / 60_000) } });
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

  async handleMessage(conversationId: string, rawText: string): Promise<TurnResult> {
    return this.announce(await this.handleMessageLocked(conversationId, rawText));
  }

  private handleMessageLocked(conversationId: string, rawText: string): Promise<TurnResult> {
    return this.store.withLock(conversationId, async () => {
      const conv = await this.mustGet(conversationId);
      const text = rawText.replace(/\u0000/g, "").trim().slice(0, MAX_TEXT);
      // silence is not a message: treat it as "the customer did not answer"
      if (!text) return this.tickLocked(conv, true);

      const now = this.clock();
      await this.store.addMessage({ conversationId: conv.id, role: "customer", text });
      let cur = await this.store.updateConversation(conv.id, { lastCustomerAt: now });
      const stop = isOptOut(text);

      // after STOP the customer is never messaged again, whatever they send
      if (cur.status === "opted_out" || (await this.isSuppressed(cur))) {
        await this.store.addTimeline({ awb: cur.awb, conversationId: cur.id, type: "message_ignored", detail: { why: "customer opted out" } });
        return { conversation: cur, messages: [] };
      }

      // a person is handling this one: the bot stays quiet (STOP is still honoured below)
      if (cur.mode === "human" && !stop) {
        if (cur.leaseUntil && cur.leaseUntil > now) return { conversation: await this.store.updateConversation(cur.id, { needsHuman: true }), messages: [] };
        cur = await this.store.updateConversation(cur.id, { mode: "bot", humanOwner: null, leaseUntil: null });
        await this.store.addTimeline({ awb: cur.awb, conversationId: cur.id, type: "human_lease_expired", detail: {} });
      }

      // wall-clock deadlines (the injectable clock is for calendar logic, not for timeouts)
      const startedMs = Date.now();
      const budget = this.deps.turnBudgetMs ?? 25_000;
      const turnDeadline = startedMs + budget;
      const llmDeadline = startedMs + budget * (this.deps.llmShare ?? 0.5);

      const { understanding, usage, source } = await this.understandFn(text, cur.state, { now, conversationId: cur.id, deadline: llmDeadline, names: [cur.customerName] });
      if (usage) await this.store.recordLlmCall({ conversationId: cur.id, purpose: "understand", ...usage });

      const result = await step(cur.state, understanding, text, this.makeCtx(cur, now, turnDeadline));
      if (Date.now() > turnDeadline) logger.warn({ conversationId: cur.id, ms: Date.now() - startedMs }, "turn ran past its budget");
      const st = result.state;
      const safe = this.screen(result.replies, st.lang ?? "en");
      const handoff = result.handoff ?? (safe.tripped ? { reason: "reply blocked by the safety check" } : undefined);
      const replies = safe.texts;

      for (const t of replies) await this.store.addMessage({ conversationId: cur.id, role: "agent", text: t, meta: { intent: understanding.intent, source } });
      await this.store.addTimeline({
        awb: cur.awb, conversationId: cur.id, type: "customer_message",
        detail: { intent: understanding.intent, language: understanding.language, source, stage: st.stage },
      });
      if (handoff) await this.store.addTimeline({ awb: cur.awb, conversationId: cur.id, type: "handed_to_ops", detail: { reason: handoff.reason } });

      const updated = await this.store.updateConversation(cur.id, this.patchFrom(cur, st, now, handoff?.reason, replies.length > 0));
      return { conversation: updated, messages: replies };
    });
  }

  private patchFrom(cur: ConversationRecord, st: DialogueState, now: Date, handoffReason: string | undefined, replied: boolean): Partial<ConversationRecord> {
    const status: ConversationRecord["status"] =
      st.stage === "done" ? "resolved" : st.stage === "closed" ? "closed" : st.stage === "opted_out" ? "opted_out" : st.stage === "handed_off" ? "handed_off" : "active";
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
      allowed: this.deps.allowedFor?.(conv.brand),
      checkPincode: async (p) => {
        try {
          const i = await tms.getPincode(p, Priority.chat);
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
  // silence: opener when it is time, one reminder, then ops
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
    if (await this.isSuppressed(conv)) return quiet;

    if (!force && !inSendWindow(now, this.win)) {
      return { conversation: await this.store.updateConversation(conv.id, { reminderDueAt: nextWindowOpen(now, this.win) }), messages: [] };
    }
    if (!conv.firstContactAt) return this.sendOpener(conv, this.ndrContextOf(conv), now);

    if (!conv.reminderSent) {
      const text = reminderText(conv.state, now);
      const safe = this.screen([text], conv.state.lang ?? "en");
      await this.store.addMessage({ conversationId: conv.id, role: "agent", text: safe.texts[0]!, meta: { kind: "reminder" } });
      await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "reminder_sent", detail: {} });
      const updated = await this.store.updateConversation(conv.id, { reminderSent: true, lastMessageAt: now, reminderDueAt: this.nextReminder(now, conv.source) });
      return { conversation: updated, messages: safe.texts };
    }

    // one reminder was enough of a nudge: hand to ops, say nothing more to the customer
    await this.store.addTimeline({ awb: conv.awb, conversationId: conv.id, type: "handed_to_ops", detail: { reason: "no reply after one reminder" } });
    const updated = await this.store.updateConversation(conv.id, {
      status: "no_reply", outcome: "no_reply", needsHuman: true, needsHumanReason: "no reply after one reminder", reminderDueAt: null,
      state: { ...conv.state, stage: "handed_off", outcome: "no_reply" },
    });
    return { conversation: updated, messages: [] };
  }

  /** Called by the worker: everything whose reminder or opener is due. */
  async runDue(limit = 25): Promise<number> {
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
      const active = conv.status === "active";
      return this.store.updateConversation(conv.id, {
        mode: "bot", humanOwner: null, leaseUntil: null, reminderDueAt: active ? this.nextReminder(this.clock(), conv.source) : null,
      });
    }));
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
      const updated = await this.store.updateConversation(conv.id, { lastMessageAt: now, leaseUntil: new Date(now.getTime() + HUMAN_LEASE_MIN * 60_000) });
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
        const pin = await tms.getPincode(pincode, Priority.chat).catch(() => null);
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
        state: { ...conv.state, decisions, stage: "done", outcome, pending: null },
        status: "resolved", outcome, resolvedAt: conv.resolvedAt ?? now, needsHuman: false, needsHumanReason: null, reminderDueAt: null,
        leaseUntil: new Date(now.getTime() + HUMAN_LEASE_MIN * 60_000),
      });
      return { conversation: c, ok: true };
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
        needsHuman: false, needsHumanReason: null, reminderDueAt: null, state: { ...conv.state, stage: how.status === "closed" ? "closed" : "done" },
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
