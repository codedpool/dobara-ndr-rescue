import { buildApp } from "./app.js";
import { Signer } from "./console/session.js";
import { ConversationEvents } from "./lib/events.js";
import { BrandBook } from "./agent/brand.js";
import { Orchestrator } from "./agent/orchestrator.js";
import { seedLlmSpend } from "./agent/understand.js";
import { config } from "./config.js";
import { connect, runMigrations } from "./db/index.js";
import { logger } from "./lib/logger.js";
import { MemoryStore } from "./store/memory.js";
import { PgStore } from "./store/pg.js";
import type { Store } from "./store/types.js";
import { createTmsFactory } from "./tms/factory.js";
import { startWorkers } from "./workers/index.js";
import { Ingestor } from "./workers/ingest.js";
import { createVoice } from "./voice/index.js";

let store: Store;
let closeDb: () => Promise<void> = async () => undefined;
if (config.DATABASE_URL) {
  const conn = connect();
  await runMigrations(conn.db);
  store = new PgStore(conn.db);
  closeDb = conn.close;
} else {
  logger.warn("DATABASE_URL is not set: using an in-memory store, nothing will survive a restart");
  store = new MemoryStore();
}

// the model-spend cap must survive restarts
seedLlmSpend(await store.llmSpendTotal());

const tmsFor = createTmsFactory();
const events = new ConversationEvents();
const signer = new Signer(config.SESSION_SECRET);
const voice = config.VOICE_ENABLED ? createVoice({ rumik: config.RUMIK_API_KEY, cartesia: config.CARTESIA_API_KEY, openai: config.OPENAI_API_KEY }) : null;
if (!voice) logger.info("voice calls are off (they need CARTESIA_API_KEY, and RUMIK_API_KEY for the Hindi voice)");
const brands = await new BrandBook(store).load();
const orch = new Orchestrator({
  store, tmsFor, brands, reminderDelayMin: config.REMINDER_DELAY_MIN, window: { start: config.SEND_WINDOW_START, end: config.SEND_WINDOW_END },
  turnBudgetMs: config.TURN_BUDGET_MS, llmShare: config.LLM_SHARE_OF_TURN, events,
  voice: voice ? { ringMs: config.VOICE_RING_SEC * 1000, window: { start: config.CALL_WINDOW_START, end: config.CALL_WINDOW_END } } : undefined,
});

const keys = [config.TMS_API_KEY, ...(config.TMS_API_KEYS?.split(",") ?? [])].map((k) => k?.trim()).filter((k): k is string => !!k);
const ingestor = config.POLL_ENABLED && keys.length ? new Ingestor({ store, orch, tmsFor, keys, maxNewPerCycle: config.POLL_MAX_NEW_PER_CYCLE }) : null;
const workers = config.WORKERS ? startWorkers({ orch, store, tmsFor, ingestor, events, pollEverySec: config.POLL_INTERVAL_SEC, recoverAfterSec: config.RECOVER_AFTER_SEC }) : null;

const app = await buildApp({
  orch, store, tmsFor,
  console: {
    events, signer, brands, password: config.CONSOLE_PASSWORD, llmBudgetUsd: config.LLM_BUDGET_USD, secureCookies: process.env.NODE_ENV === "production",
    cost: { usdInr: config.USD_INR, msgCostInr: config.MSG_COST_INR, gstRate: config.GST_RATE },
  },
  chat: { events, signer, demoApiKey: config.DEMO_ENABLED ? config.TMS_API_KEY : undefined },
  voice: voice ? { signer, ...voice, maxCallMs: config.VOICE_MAX_CALL_SEC * 1000, callsPerDay: config.VOICE_CALLS_PER_DAY } : undefined,
  trustProxy: config.TRUST_PROXY,
});

const stop = async (signal: string) => {
  logger.info({ signal }, "shutting down");
  await workers?.stop();
  await app.close();
  await closeDb();
  process.exit(0);
};
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));

await app.listen({ port: config.PORT, host: "0.0.0.0" });
logger.info({ evalHooks: config.EVAL_HOOKS, workers: config.WORKERS, polling: !!ingestor }, "ready");
