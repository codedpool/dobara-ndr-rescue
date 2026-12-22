import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Orchestrator } from "./agent/orchestrator.js";
import { config } from "./config.js";
import { logger } from "./lib/logger.js";
import { registerChatRoutes, type ChatDeps } from "./routes/chat.js";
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
  trustProxy?: boolean;
}

export async function buildApp(ctx?: AppContext) {
  // chat links carry a signed token longer than the default 100-character route parameter limit
  const app = Fastify({ loggerInstance: logger, bodyLimit: 256 * 1024, routerOptions: { maxParamLength: 400 }, trustProxy: ctx?.trustProxy ?? false });

  app.get("/api/health", async () => ({ ok: true }));

  if (ctx && (ctx.evalHooks ?? config.EVAL_HOOKS)) registerEvalRoutes(app, ctx);
  if (ctx?.console) await registerConsoleRoutes(app, { ...ctx.console, orch: ctx.orch, store: ctx.store });
  if (ctx?.chat) registerChatRoutes(app, { ...ctx.chat, orch: ctx.orch, store: ctx.store, tmsFor: ctx.tmsFor });

  // serve the built client in production
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(here, "../../client/dist");
  if (fs.existsSync(clientDist)) {
    await app.register(fastifyStatic, { root: clientDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) return reply.code(404).send({ error: "not_found" });
      return reply.sendFile("index.html");
    });
  }

  return app;
}
