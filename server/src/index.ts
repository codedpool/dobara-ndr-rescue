import { buildApp } from "./app.js";
import { config } from "./config.js";
import { logger } from "./lib/logger.js";

const app = await buildApp();

const stop = async (signal: string) => {
  logger.info({ signal }, "shutting down");
  await app.close();
  process.exit(0);
};
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));

await app.listen({ port: config.PORT, host: "0.0.0.0" });
