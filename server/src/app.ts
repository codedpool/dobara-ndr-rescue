import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Orchestrator } from "./agent/orchestrator.js";
import { config } from "./config.js";
import { logger } from "./lib/logger.js";
import { registerEvalRoutes } from "./routes/eval.js";
import type { Store } from "./store/types.js";
import type { TmsClient } from "./tms/client.js";

export interface AppContext {
  orch: Orchestrator;
  store: Store;
  tmsFor(apiKey: string): TmsClient;
  evalHooks?: boolean;
}

export async function buildApp(ctx?: AppContext) {
  const app = Fastify({ loggerInstance: logger, bodyLimit: 256 * 1024 });

  app.get("/api/health", async () => ({ ok: true }));

  if (ctx && (ctx.evalHooks ?? config.EVAL_HOOKS)) registerEvalRoutes(app, ctx);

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
