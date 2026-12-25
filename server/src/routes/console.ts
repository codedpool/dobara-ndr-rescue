import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { OrchestratorError, type HumanAction, type Orchestrator } from "../agent/orchestrator.js";
import { policySchema, type BrandBook, type BrandPolicy } from "../agent/brand.js";
import { buildOpener } from "../agent/dialogue.js";
import { dateLabel, render, SLOT_LABEL, type Lang } from "../agent/i18n.js";
import { validDates } from "../agent/dates.js";
import { llmSpend } from "../agent/understand.js";
import { computeMetrics, waitedMinutes, type CostModel } from "../console/metrics.js";
import { readCookie, samePassword, sessionCookie, type Signer } from "../console/session.js";
import type { ConversationEvents } from "../lib/events.js";
import { logger } from "../lib/logger.js";
import { chatToken } from "./chat.js";
import type { ConversationRecord, MessageRecord, Store } from "../store/types.js";

export interface ConsoleDeps {
  orch: Orchestrator;
  store: Store;
  events: ConversationEvents;
  signer: Signer;
  /** Shared console password. Unset means the console is open (local development only). */
  password?: string;
  cost: CostModel;
  llmBudgetUsd: number;
  secureCookies?: boolean;
  voice?: boolean;
  /** Per-brand rules. Unset: the Brands page has nothing to edit. */
  brands?: BrandBook;
}

const COOKIE = "ndr_console";
const SESSION_HOURS = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const loginBody = z.object({ name: z.string().trim().min(1).max(40).regex(/^[\p{L}\p{N} ._'-]+$/u, "letters, numbers and spaces only"), password: z.string().max(200).default("") });
const textBody = z.object({ text: z.string().min(1).max(2000) });
const actionBody: z.ZodType<HumanAction> = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reattempt"), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slot: z.enum(["morning", "afternoon", "evening"]) }),
  z.object({ action: z.literal("address"), line1: z.string().max(200), landmark: z.string().max(200), pincode: z.string().max(10) }),
  z.object({ action: z.literal("prepaid") }),
  z.object({ action: z.literal("rto"), reason: z.string().max(200).default("") }),
]);
const resolveBody = z.object({ status: z.enum(["resolved", "closed"]), note: z.string().max(500).optional() });
const brandBody = z.object({ brand: z.string().trim().min(1).max(80), policy: policySchema });
const previewBody = z.object({ brand: z.string().trim().min(1).max(80), policy: policySchema, lang: z.enum(["en", "hinglish", "hi", "ta"]) });

/** The agent's own words under a set of rules, so ops can read them before saving. Built from the real templates. */
function preview(brand: string, policy: BrandPolicy, lang: Lang, now: Date) {
  const who = { brand, name: "Kavya", city: "Mumbai", line1: "", pincode: "400013", preferredLanguage: lang };
  const reply = policy.languages.includes(lang) ? lang : null;
  const day = validDates(now)[0]!;
  const open = (reason: "COD_NOT_READY" | "CUSTOMER_REFUSED" | "ADDRESS_ISSUE", remark: string) => buildOpener({ ...who, reason, remark }, now, policy);
  return {
    allowed: reply !== null,
    messages: [
      { when: "Cash wasn't ready", text: open("COD_NOT_READY", "") },
      { when: "Refused at the door", text: open("CUSTOMER_REFUSED", "") },
      { when: "Address problem", text: open("ADDRESS_ISSUE", "landmark missing") },
      ...(reply ? [{ when: "New slot booked", text: render("reattempt_done", reply, { tone: policy.tone, date: dateLabel(day, reply), slot: SLOT_LABEL[reply].evening }) }] : []),
    ],
  };
}

const listQuery = z.object({
  status: z.string().optional(), brand: z.string().optional(), reason: z.string().optional(), language: z.string().optional(),
  outcome: z.string().optional(), mode: z.string().optional(), source: z.string().optional(), q: z.string().max(64).optional(),
  needsHuman: z.enum(["true", "false"]).optional(), limit: z.coerce.number().int().min(1).max(500).default(100), offset: z.coerce.number().int().min(0).default(0),
});

export const maskPhone = (p: string) => (p.length > 4 ? `${"•".repeat(Math.max(0, p.length - 4))}${p.slice(-4)}` : "••••");

/** What the list shows. No API key, no phone hash, phone masked. */
export function summary(c: ConversationRecord, last: MessageRecord | undefined, now = new Date()) {
  return {
    id: c.id, awb: c.awb, brand: c.brand, reason: c.reasonCode, remark: c.courierRemark, customerName: c.customerName, phone: maskPhone(c.customerPhone),
    city: c.city, codAmount: c.codAmount, language: c.language, status: c.status, outcome: c.outcome, mode: c.mode, humanOwner: c.humanOwner,
    leaseUntil: c.leaseUntil, needsHuman: c.needsHuman, needsHumanReason: c.needsHumanReason, stage: c.state.stage, source: c.source,
    startedAt: c.startedAt, firstContactAt: c.firstContactAt, lastMessageAt: c.lastMessageAt, lastCustomerAt: c.lastCustomerAt, resolvedAt: c.resolvedAt,
    updatedAt: c.updatedAt, slaBreached: waitedMinutes(c, now) > 30,
    lastMessage: last ? { role: last.role, text: last.text.length > 160 ? `${last.text.slice(0, 157)}...` : last.text, at: last.createdAt } : null,
  };
}

function fail(reply: FastifyReply, err: unknown) {
  if (err instanceof OrchestratorError) {
    const status = err.code === "not_found" ? 404 : err.code === "conflict" ? 409 : err.code === "forbidden" ? 403 : 422;
    return reply.code(status).send({ error: err.code, message: err.message });
  }
  logger.error({ err }, "console request failed");
  return reply.code(500).send({ error: "internal", message: "something went wrong" });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = FastifyInstance<any, any, any, any>;

export async function registerConsoleRoutes(app: App, d: ConsoleDeps): Promise<void> {
  if (!d.password) logger.warn("CONSOLE_PASSWORD is not set: the ops console is open to anyone who can reach it");

  const agentOf = (req: FastifyRequest): string | null => {
    const s = d.signer.verify<{ name: string; kind: string }>(readCookie(req.headers.cookie, COOKIE));
    return s && s.kind === "console" ? s.name : null;
  };

  app.post("/api/console/login", async (req, reply) => {
    const body = loginBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "bad_request", message: "enter your name (letters, numbers and spaces)" });
    if (d.password && !samePassword(body.data.password, d.password)) {
      await new Promise((r) => setTimeout(r, 400)); // slow down guessing
      return reply.code(401).send({ error: "unauthorized", message: "wrong password" });
    }
    const token = d.signer.sign({ kind: "console", name: body.data.name, exp: Date.now() + SESSION_HOURS * 3600_000 });
    reply.header("set-cookie", sessionCookie(COOKIE, token, SESSION_HOURS * 3600, d.secureCookies ?? false));
    return reply.send({ name: body.data.name });
  });

  app.post("/api/console/logout", async (_req, reply) => {
    reply.header("set-cookie", sessionCookie(COOKIE, "", 0, d.secureCookies ?? false));
    return reply.send({ ok: true });
  });

  await app.register(async (r: App) => {
    r.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
      const agent = agentOf(req);
      if (!agent) return reply.code(401).send({ error: "unauthorized", message: "log in first" });
      (req as FastifyRequest & { agent: string }).agent = agent;
    });
    const me = (req: FastifyRequest) => (req as FastifyRequest & { agent: string }).agent;

    r.get("/me", async (req) => ({ name: me(req), passwordProtected: !!d.password }));

    r.get("/conversations", async (req, reply) => {
      const q = listQuery.safeParse(req.query);
      if (!q.success) return reply.code(400).send({ error: "bad_request", message: q.error.issues[0]?.message ?? "bad query" });
      const { needsHuman, limit, ...rest } = q.data;
      // one extra row tells the page whether there is more to load
      const found = await d.store.listConversations({ ...rest, limit: limit + 1, needsHuman: needsHuman === undefined ? undefined : needsHuman === "true" });
      const rows = found.slice(0, limit);
      const last = await d.store.lastMessages(rows.map((c) => c.id));
      return { items: rows.map((c) => summary(c, last.get(c.id))), hasMore: found.length > limit };
    });

    r.get<{ Params: { id: string } }>("/conversations/:id", async (req, reply) => {
      const c = UUID.test(req.params.id) ? await d.store.getConversation(req.params.id) : null;
      if (!c) return reply.code(404).send({ error: "not_found", message: "no such conversation" });
      const [messages, timeline, writes, calls] = await Promise.all([d.store.listMessages(c.id), d.store.listTimeline(c.awb), d.store.listWrites({ awb: c.awb }), d.store.listCalls(c.id)]);
      return {
        conversation: {
          ...summary(c, messages[messages.length - 1]),
          attemptNo: c.attemptNo, preferredLanguage: c.preferredLanguage, script: c.script, reminderDueAt: c.reminderDueAt, reminderSent: c.reminderSent,
          addressOnFile: { line1: c.state.onFile.line1, pincode: c.state.onFile.pincode, city: c.city },
          dialogue: { stage: c.state.stage, pending: c.state.pending, slots: c.state.slots, clarify: c.state.clarify, decisions: c.state.decisions, held: c.state.held ?? false, lang: c.state.lang },
        },
        // the agent may call while there is still something to settle
        canCall: (d.voice ?? false) && d.orch.policyFor(c.brand).calls && (c.status === "active" || c.status === "no_reply"),
        calls: calls.map((k) => ({ id: k.id, trigger: k.trigger, requestedBy: k.requestedBy, status: k.status, at: k.createdAt, answeredAt: k.answeredAt, endedAt: k.endedAt, endReason: k.endReason, turns: k.turns, costInr: k.costInr })),
        messages: messages.map((m) => ({ id: m.id, role: m.role, text: m.text, meta: m.meta, at: m.createdAt })),
        timeline: timeline.map((t) => ({ id: t.id, type: t.type, detail: t.detail, at: t.createdAt, conversationId: t.conversationId })),
        writes: writes.map((w) => ({ id: w.id, action: w.action, payload: w.payload, status: w.status, attempts: w.attempts, error: w.error, at: w.createdAt, updatedAt: w.updatedAt })),
      };
    });

    // revealing the full number is deliberate and leaves a trace
    r.get<{ Params: { id: string } }>("/conversations/:id/contact", async (req, reply) => {
      const c = UUID.test(req.params.id) ? await d.store.getConversation(req.params.id) : null;
      if (!c) return reply.code(404).send({ error: "not_found", message: "no such conversation" });
      await d.store.addTimeline({ awb: c.awb, conversationId: c.id, type: "phone_revealed", detail: { agent: me(req) } });
      return { phone: c.customerPhone };
    });

    // the web chat stands in for WhatsApp: ops can open the customer's side of any conversation
    r.post<{ Params: { id: string } }>("/conversations/:id/chat-link", async (req, reply) => {
      const c = UUID.test(req.params.id) ? await d.store.getConversation(req.params.id) : null;
      if (!c) return reply.code(404).send({ error: "not_found", message: "no such conversation" });
      await d.store.addTimeline({ awb: c.awb, conversationId: c.id, type: "chat_link_issued", detail: { agent: me(req) } });
      const token = chatToken(d.signer, c.id);
      return { token, path: `/c/${token}` };
    });

    const withConv = <B>(handler: (id: string, agent: string, body: B) => Promise<unknown>, schema?: z.ZodType<B>) =>
      async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
        if (!UUID.test(req.params.id)) return reply.code(404).send({ error: "not_found", message: "no such conversation" });
        let body = undefined as B;
        if (schema) {
          const parsed = schema.safeParse(req.body);
          if (!parsed.success) return reply.code(400).send({ error: "bad_request", message: parsed.error.issues[0]?.message ?? "bad request" });
          body = parsed.data;
        }
        try {
          return reply.send(await handler(req.params.id, me(req), body));
        } catch (err) {
          return fail(reply, err);
        }
      };

    r.post("/conversations/:id/takeover", withConv(async (id, agent) => ({ conversation: summary(await d.orch.takeover(id, agent), undefined) })));
    r.post("/conversations/:id/release", withConv(async (id, agent) => ({ conversation: summary(await d.orch.release(id, agent), undefined) })));
    r.post("/conversations/:id/call", withConv(async (id, agent) => {
      const { conversation, call } = await d.orch.placeCall(id, { trigger: "ops", agent });
      return { conversation: summary(conversation, undefined), call: { id: call.id, status: call.status, ringingUntil: call.ringingUntil } };
    }));
    r.post("/conversations/:id/messages", withConv(async (id, agent, b: { text: string }) => {
      const res = await d.orch.humanSend(id, agent, b.text);
      return { conversation: summary(res.conversation, undefined) };
    }, textBody));
    r.post("/conversations/:id/actions", withConv(async (id, agent, b: HumanAction) => {
      const res = await d.orch.humanAction(id, agent, b);
      return { ok: res.ok, reason: res.reason ?? null, conversation: summary(res.conversation, undefined) };
    }, actionBody));
    r.post("/conversations/:id/approve", withConv(async (id, agent) => {
      const res = await d.orch.approve(id, agent);
      return { ok: res.ok, reason: res.reason ?? null, conversation: summary(res.conversation, undefined) };
    }));
    r.post("/conversations/:id/resolve", withConv(async (id, agent, b: { status: "resolved" | "closed"; note?: string }) => ({
      conversation: summary(await d.orch.humanResolve(id, agent, b), undefined),
    }), resolveBody));

    // does the courier deliver there? `:id` picks the TMS account to ask
    r.get<{ Params: { id: string; pin: string } }>("/conversations/:id/pincode/:pin", async (req, reply) => {
      const { id, pin } = req.params;
      if (!/^[1-9]\d{5}$/.test(pin)) return reply.code(400).send({ error: "bad_request", message: "a pincode has 6 digits" });
      if (!UUID.test(id)) return reply.code(404).send({ error: "not_found", message: "no such conversation" });
      try {
        return await d.orch.pincode(id, pin);
      } catch (err) {
        if (err instanceof OrchestratorError) return fail(reply, err);
        return reply.code(503).send({ error: "tms_unavailable", message: "the TMS did not answer" });
      }
    });

    r.get("/brands", async () => ({ items: (await d.brands?.list()) ?? [] }));
    r.post("/brands", async (req, reply) => {
      const b = brandBody.safeParse(req.body);
      if (!b.success || !d.brands) return reply.code(400).send({ error: "bad_request", message: b.error?.issues[0]?.message ?? "brand rules cannot be edited here" });
      if (!(await d.brands.list()).some((x) => x.name === b.data.brand)) return reply.code(404).send({ error: "not_found", message: "no shipments from that brand yet" });
      await d.brands.save(b.data.brand, b.data.policy, me(req));
      return { items: await d.brands.list() };
    });
    r.post("/brands/preview", async (req, reply) => {
      const b = previewBody.safeParse(req.body);
      if (!b.success) return reply.code(400).send({ error: "bad_request", message: b.error.issues[0]?.message ?? "bad request" });
      return preview(b.data.brand, b.data.policy, b.data.lang, new Date());
    });

    r.get("/metrics", async (req) => {
      const source = (req.query as { source?: string }).source || undefined;
      const metrics = computeMetrics(await d.store.statsRows({ source }), d.cost);
      return { ...metrics, llmBudget: { spentUsd: Math.round(llmSpend() * 10_000) / 10_000, capUsd: d.llmBudgetUsd } };
    });

    // live updates: one event per changed conversation; the page refetches what it shows
    r.get("/events", (req, reply) => {
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
      res.write(": connected\n\n");
      const off = d.events.on((e) => res.write(`event: conversation\ndata: ${JSON.stringify(e)}\n\n`));
      const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
      req.raw.on("close", () => {
        off();
        clearInterval(ping);
      });
    });
  }, { prefix: "/api/console" });
}
