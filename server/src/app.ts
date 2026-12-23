import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Orchestrator } from "./agent/orchestrator.js";
import { config } from "./config.js";
import { logger } from "./lib/logger.js";
import { registerChatRoutes, type ChatDeps } from "./routes/chat.js";
import { registerCallRoutes, type CallDeps } from "./routes/call.js";
import { registerConsoleRoutes, type ConsoleDeps } from "./routes/console.js";
import { registerEvalRoutes } from "./routes/eval.js";
import type { Store } from "./store/types.js";
import type { TmsClient } from "./tms/client.js";

export interface AppContext {
  orch: Orchestrator;
  store: Store;
  tmsFor(apiKey: string): TmsClient;
  evalHooks?: boolean;
  console?: Omit<ConsoleDeps, "orch" | "store">;
  chat?: Omit<ChatDeps, "orch" | "store" | "tmsFor">;
  voice?: Omit<CallDeps, "orch" | "store">;
  trustProxy?: boolean;
}

export async function buildApp(ctx?: AppContext) {
  // chat links carry a signed token longer than the default 100-character route parameter limit
  const app = Fastify({ loggerInstance: logger, bodyLimit: 256 * 1024, routerOptions: { maxParamLength: 400 }, trustProxy: ctx?.trustProxy ?? false });

  // our own failures (a bad query, a bug) are logged in full but never shown: the message may carry SQL or data.
  // Errors that are about the request (validation, 4xx) keep their message, which is written for the caller.
  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) {
      req.log.error({ err }, "request failed");
      return reply.code(status).send({ error: "internal", message: "Something went wrong on our side. It has been logged." });
    }
    return reply.code(status).send({ error: "bad_request", message: err.message });
  });

  app.get("/api/health", async () => ({ ok: true }));

  if (ctx && (ctx.evalHooks ?? config.EVAL_HOOKS)) registerEvalRoutes(app, ctx);
  if (ctx?.voice) await registerCallRoutes(app, { ...ctx.voice, orch: ctx.orch, store: ctx.store });
  if (ctx?.console) await registerConsoleRoutes(app, { voice: !!ctx.voice, ...ctx.console, orch: ctx.orch, store: ctx.store });
  if (ctx?.chat) registerChatRoutes(app, { voice: !!ctx.voice, ...ctx.chat, orch: ctx.orch, store: ctx.store, tmsFor: ctx.tmsFor });

  // serve the built client in production
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(here, "../../client/dist");
  if (fs.existsSync(clientDist)) {
    await app.register(fastifyStatic, {
      root: clientDist, wildcard: false, cacheControl: false,
      // built files carry a content hash in their name, so a phone can keep them; index.html is always rechecked
      setHeaders: (res, file) => {
        const hashed = file.includes(`${path.sep}assets${path.sep}`) || file.includes("/assets/");
        res.setHeader("cache-control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
    app.setNotFoundHandler((req, reply) => {
      // a missing file is a 404, never the page: HTML served as a script fails silently
      if (req.url.startsWith("/api/") || req.url.startsWith("/assets/")) return reply.code(404).send({ error: "not_found" });
      return reply.sendFile("index.html");
    });
  }

  return app;
}
