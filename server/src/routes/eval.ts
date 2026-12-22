import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { OrchestratorError, type Orchestrator } from "../agent/orchestrator.js";
import { logger } from "../lib/logger.js";
import type { Store } from "../store/types.js";
import type { TmsClient } from "../tms/client.js";
import { TmsRejectedError } from "../tms/client.js";
import { keyHash } from "../tms/factory.js";
import { Priority } from "../tms/limiter.js";

const START_BUDGET_MS = 20_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const startBody = z.object({ awb: z.string().trim().min(1).max(64), tms_api_key: z.string().trim().min(1).max(256) });
const messageBody = z.object({ text: z.string().max(10_000) });

export interface EvalDeps {
  orch: Orchestrator;
  store: Store;
  tmsFor(apiKey: string): TmsClient;
}

const out = (messages: string[]) => ({ messages: messages.map((text) => ({ text })) });

function fail(reply: FastifyReply, err: unknown) {
  if (err instanceof OrchestratorError) {
    const status = err.code === "not_found" ? 404 : err.code === "conflict" ? 409 : err.code === "forbidden" ? 403 : 422;
    return reply.code(status).send({ error: err.code, message: err.message });
  }
  logger.error({ err }, "eval hook failed");
  return reply.code(500).send({ error: "internal", message: "something went wrong handling that request" });
}

/**
 * The grader's hooks. Only registered when EVAL_HOOKS is on.
 * Both calls answer after everything is done, TMS write-back included.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerEvalRoutes(app: FastifyInstance<any, any, any, any>, d: EvalDeps): void {
  app.post("/api/eval/conversations", async (req, reply) => {
    const body = startBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "bad_request", message: "send {awb, tms_api_key}" });
    const { awb, tms_api_key: apiKey } = body.data;
    try {
      let page;
      try {
        page = await d.tmsFor(apiKey).withDeadline(Date.now() + START_BUDGET_MS).listNdr({ awb, priority: Priority.chat });
      } catch (err) {
        if (err instanceof TmsRejectedError) {
          return reply.code(err.status === 401 || err.status === 403 ? 401 : 404).send({ error: "tms_rejected", message: err.message });
        }
        logger.warn({ err }, "could not read the NDR from the TMS");
        return reply.code(502).send({ error: "tms_unavailable", message: "could not read the NDR from the TMS" });
      }
      const ev = page.data.find((e) => e.awb === awb);
      if (!ev) return reply.code(404).send({ error: "not_found", message: `no NDR for ${awb}` });

      // a retried request for a conversation nobody has spoken in yet returns the same conversation
      const h = keyHash(apiKey);
      const prior = (await d.store.conversationsByAwb(awb)).find((c) => c.source === "eval" && c.tmsKeyHash === h && c.status === "active" && c.lastCustomerAt === null && c.firstContactAt !== null);
      if (prior) {
        const opener = (await d.store.listMessages(prior.id)).filter((m) => m.role === "agent").map((m) => m.text);
        return reply.send({ conversation_id: prior.id, ...out(opener) });
      }

      const r = await d.orch.start(ev, apiKey, { source: "eval", enforceWindow: false });
      return reply.send({ conversation_id: r.conversation.id, ...out(r.messages) });
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post<{ Params: { id: string } }>("/api/eval/conversations/:id/messages", async (req, reply) => {
    const { id } = req.params;
    const body = messageBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "bad_request", message: "send {text}" });
    try {
      await mustBeEval(d.store, id);
      const r = await d.orch.handleMessage(id, body.data.text);
      return reply.send(out(r.messages));
    } catch (err) {
      return fail(reply, err);
    }
  });

  // not part of the grader's contract: lets a test simulate "the customer never answered"
  app.post<{ Params: { id: string } }>("/api/eval/conversations/:id/tick", async (req, reply) => {
    try {
      await mustBeEval(d.store, req.params.id);
      const r = await d.orch.tick(req.params.id, { force: true });
      return reply.send(out(r.messages));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.get<{ Params: { id: string } }>("/api/eval/conversations/:id", async (req, reply) => {
    try {
      const c = await mustBeEval(d.store, req.params.id);
      return reply.send({
        conversation_id: c.id, awb: c.awb, status: c.status, outcome: c.outcome, language: c.language, needs_human: c.needsHuman, stage: c.state.stage,
      });
    } catch (err) {
      return fail(reply, err);
    }
  });
}

/** The hooks may only drive conversations they started. */
async function mustBeEval(store: Store, id: string) {
  const c = UUID.test(id) ? await store.getConversation(id) : null;
  if (!c || c.source !== "eval") throw new OrchestratorError("not_found", `no conversation ${id}`);
  return c;
}
