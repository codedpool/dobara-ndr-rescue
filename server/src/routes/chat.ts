import type { BrandPolicy } from "../agent/brand.js";
import { QUICK_REPLIES } from "../agent/i18n.js";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { OrchestratorError, type Orchestrator } from "../agent/orchestrator.js";
import type { Signer } from "../console/session.js";
import type { ConversationEvents } from "../lib/events.js";
import { logger } from "../lib/logger.js";
import { RateLimiter } from "../lib/rateLimit.js";
import type { CallRecord, ConversationRecord, MessageRecord, Store } from "../store/types.js";
import { TmsRejectedError, type TmsClient } from "../tms/client.js";
import { keyHash } from "../tms/factory.js";
import { REASONS } from "../tms/types.js";

export interface ChatDeps {
  orch: Orchestrator;
  store: Store;
  events: ConversationEvents;
  signer: Signer;
  tmsFor(apiKey: string): TmsClient;
  /** The TMS key demo conversations are created with. No key means no demo. */
  demoApiKey?: string;
  limits?: Partial<ChatLimits>;
  now?: () => number;
  /** Calls can be answered (speech keys are set). */
  voice?: boolean;
}

export interface ChatLimits {
  messagesPerConversationPerMin: number;
  messagesPerIpPerMin: number;
  demoStartsPerIpPerHour: number;
  demoStartsPerHour: number;
}

const DEFAULT_LIMITS: ChatLimits = { messagesPerConversationPerMin: 10, messagesPerIpPerMin: 30, demoStartsPerIpPerHour: 5, demoStartsPerHour: 30 };
const LINK_DAYS = 7;
const DEMO_BUDGET_MS = 20_000;

/** A customer's link to their own conversation. Signed, so it cannot be guessed or edited into someone else's. */
export function chatToken(signer: Signer, conversationId: string, now = Date.now()): string {
  return signer.sign({ kind: "chat", cid: conversationId, exp: now + LINK_DAYS * 86_400_000 });
}

export function readChatToken(signer: Signer, token: string | undefined): string | null {
  const p = signer.verify<{ kind: string; cid: string }>(token);
  return p && p.kind === "chat" && typeof p.cid === "string" ? p.cid : null;
}

const messageBody = z.object({ text: z.string().trim().min(1).max(1000) });
const demoBody = z.object({
  reason: z.enum(REASONS),
  language: z.enum(["en", "hi", "hinglish", "ta", "auto"]).default("auto"),
  name: z.string().trim().min(1).max(40).regex(/^[\p{L} .'-]+$/u, "letters and spaces only").default("Kavya Sharma"),
});

/** What the customer sees: their own messages and ours. No internal notes, no phone, no ops names. */
function publicView(c: ConversationRecord, messages: MessageRecord[], calls: CallRecord[], policy: BrandPolicy, voiceOn: boolean, now: number) {
  const voice = voiceOn && policy.calls;
  const last = calls[0];
  const live = last && ((last.status === "ringing" && last.ringingUntil.getTime() > now) || last.status === "in_progress") ? last : null;
  const open = c.status === "active" && c.mode === "bot";
  return {
    voice: {
      enabled: voice,
      languages: policy.languages,
      canCall: voice && !live && (open || c.status === "no_reply"),
      call: live ? { status: live.status, trigger: live.trigger, ringingUntil: live.ringingUntil } : null,
    },
    calls: calls.filter((k) => k !== live).reverse().map((k) => ({
      id: k.id, at: k.createdAt, answered: !!k.answeredAt, declined: k.status === "declined",
      seconds: k.answeredAt && k.endedAt ? Math.round((k.endedAt.getTime() - k.answeredAt.getTime()) / 1000) : 0,
    })),
    // the demo customer can fast-forward the silence instead of waiting hours for the reminder and the call
    skip: c.source !== "chat" || !open || live ? null : !c.reminderSent ? "reminder" : voice && !last ? "call" : "handoff",
    conversation: {
      brand: c.brand, firstName: c.customerName.split(/\s+/)[0] ?? "", awb: c.awb, codAmount: c.codAmount, status: c.status, language: c.language,
      // after STOP we keep the transcript readable but say plainly that nothing more will come
      optedOut: c.status === "opted_out",
      fixed: c.outcome === "reattempt" || c.outcome === "address_update" || c.outcome === "prepaid",
    },
    // while the agent waits for a yes or no, offer both as buttons in the customer's language
    quickReplies: c.state.stage === "confirming" && c.mode === "bot" && c.status === "active" ? QUICK_REPLIES[c.state.lang ?? "en"] : [],
    messages: messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ id: m.id, from: m.role === "customer" ? "customer" : m.role === "human" ? "support" : "bot", text: m.text, at: m.createdAt, spoken: m.meta.channel === "voice" })),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = FastifyInstance<any, any, any, any>;

export function registerChatRoutes(app: App, d: ChatDeps): void {
  const limits = { ...DEFAULT_LIMITS, ...d.limits };
  const rl = new RateLimiter(d.now);
  const tooMany = (reply: FastifyReply, retryAfter: number, message: string) =>
    reply.code(429).header("retry-after", String(retryAfter)).send({ error: "rate_limited", message });

  const viewOf = async (c: ConversationRecord) => {
    const [messages, calls] = await Promise.all([d.store.listMessages(c.id), d.store.listCalls(c.id)]);
    return publicView(c, messages, calls, d.orch.policyFor(c.brand), d.voice ?? false, (d.now ?? Date.now)());
  };
  const conversationOf = async (req: FastifyRequest<{ Params: { token: string } }>) => {
    const id = readChatToken(d.signer, req.params.token);
    return id ? d.store.getConversation(id) : null;
  };
  const expired = (reply: FastifyReply) => reply.code(404).send({ error: "not_found", message: "this chat link is not valid or has expired" });

  app.get<{ Params: { token: string } }>("/api/chat/:token", async (req, reply) => {
    const c = await conversationOf(req);
    if (!c) return expired(reply);
    return viewOf(c);
  });

  const limited = (req: FastifyRequest, reply: FastifyReply, id: string) => {
    const wait = rl.take(`act:${id}`, limits.messagesPerConversationPerMin, 60_000) || rl.take(`ip:${req.ip}`, limits.messagesPerIpPerMin, 60_000);
    return wait ? tooMany(reply, wait, "too many requests, please wait a moment") : null;
  };
  const acting = (fn: (c: ConversationRecord) => Promise<unknown>) => async (req: FastifyRequest<{ Params: { token: string } }>, reply: FastifyReply) => {
    const c = await conversationOf(req);
    if (!c) return expired(reply);
    const stop = limited(req, reply, c.id);
    if (stop) return stop;
    try {
      await fn(c);
    } catch (err) {
      if (err instanceof OrchestratorError) return reply.code(err.code === "conflict" ? 409 : 422).send({ error: err.code, message: err.message });
      throw err;
    }
    return viewOf((await d.store.getConversation(c.id))!);
  };

  // "talk instead": the agent calls back straight away
  app.post("/api/chat/:token/call", acting((c) => d.orch.placeCall(c.id, { trigger: "customer" })));
  app.post("/api/chat/:token/call/decline", acting((c) => d.orch.declineCall(c.id)));
  // demo chats only: act as if the wait for a reply had passed
  app.post("/api/chat/:token/skip-wait", acting(async (c) => {
    if (c.source !== "chat") throw new OrchestratorError("forbidden", "only demo chats can skip the wait");
    await d.orch.tick(c.id, { force: true });
  }));

  app.post<{ Params: { token: string } }>("/api/chat/:token/messages", async (req, reply) => {
    const c = await conversationOf(req);
    if (!c) return expired(reply);
    const body = messageBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "bad_request", message: "type a message (up to 1000 characters)" });
    const wait = rl.take(`conv:${c.id}`, limits.messagesPerConversationPerMin, 60_000) || rl.take(`ip:${req.ip}`, limits.messagesPerIpPerMin, 60_000);
    if (wait) return tooMany(reply, wait, "you are sending messages too quickly, please wait a moment");
    try {
      await d.orch.handleMessage(c.id, body.data.text);
    } catch (err) {
      if (err instanceof OrchestratorError) return reply.code(422).send({ error: err.code, message: err.message });
      logger.error({ err, conversationId: c.id }, "chat message failed");
      return reply.code(500).send({ error: "internal", message: "sorry, something went wrong; please try again" });
    }
    return viewOf((await d.store.getConversation(c.id))!);
  });

  // the customer's page listens for messages that do not answer theirs: a person replying, or a reminder
  app.get<{ Params: { token: string } }>("/api/chat/:token/events", (req, reply) => {
    const id = readChatToken(d.signer, req.params.token);
    if (!id) {
      void expired(reply);
      return;
    }
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
    res.write(": connected\n\n");
    const off = d.events.on((e) => {
      if (e.id === id) res.write(`event: update\ndata: ${JSON.stringify({ status: e.status, updatedAt: e.updatedAt })}\n\n`);
    });
    const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
    req.raw.on("close", () => {
      off();
      clearInterval(ping);
    });
  });

  app.get("/api/demo", async () => ({ enabled: !!d.demoApiKey, reasons: REASONS }));

  /**
   * Public demo: create a fresh NDR in the TMS sandbox and open a chat for it, as if the courier had just failed.
   * Rate limited per visitor and overall, because every start spends TMS quota and possibly model budget.
   */
  app.post("/api/demo/start", async (req, reply) => {
    if (!d.demoApiKey) return reply.code(404).send({ error: "not_found", message: "the demo is switched off" });
    const body = demoBody.safeParse(req.body ?? {});
    if (!body.success) return reply.code(400).send({ error: "bad_request", message: body.error.issues[0]?.message ?? "bad request" });
    const wait = rl.take(`demo-ip:${req.ip}`, limits.demoStartsPerIpPerHour, 3_600_000) || rl.take("demo-all", limits.demoStartsPerHour, 3_600_000);
    if (wait) return tooMany(reply, wait, "too many demo chats started; try again later");

    const key = d.demoApiKey;
    const { reason, language, name } = body.data;
    let ev;
    try {
      ev = await d.tmsFor(key).withDeadline(Date.now() + DEMO_BUDGET_MS).createSandboxNdr(
        { reason_code: reason, customer_name: name, ...(language === "auto" ? {} : { language }) },
        `demo-${randomUUID()}`,
      );
    } catch (err) {
      logger.warn({ err }, "demo: could not create a sandbox NDR");
      const msg = err instanceof TmsRejectedError ? "the courier system refused to create a test shipment" : "the courier system is not answering right now; try again in a minute";
      return reply.code(502).send({ error: "tms_unavailable", message: msg });
    }

    // claim it in the inbox first so the poller does not open a second conversation for the same NDR
    try {
      await d.store.enqueueNdrs([{ ndrId: ev.ndr_id, tmsKeyHash: keyHash(key), awb: ev.awb, payload: ev as Record<string, unknown> }]);
      await d.store.finishNdr(ev.ndr_id, "done");
      const r = await d.orch.start(ev, key, { source: "chat", enforceWindow: false });
      const token = chatToken(d.signer, r.conversation.id);
      return reply.send({ token, path: `/c/${token}`, awb: ev.awb });
    } catch (err) {
      logger.error({ err }, "demo: could not start the conversation");
      return reply.code(500).send({ error: "internal", message: "could not start the chat" });
    }
  });
}
