import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "1" || v === "true");

const flag = (dflt: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? dflt : v === "1" || v === "true"));

const schema = z.object({
  PORT: z.coerce.number().default(8080),
  LOG_LEVEL: z.string().default("info"),
  DATABASE_URL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL_PRIMARY: z.string().default("gpt-6-luna"),
  OPENAI_MODEL_ESCALATION: z.string().default("gpt-6.1-terra"),
  // hard cap on model spend (USD). The key has $4 in total; the rest is left for graders.
  LLM_BUDGET_USD: z.coerce.number().default(3),
  // one model call may take this long; there are no SDK-level retries (the escalation model is the retry)
  LLM_TIMEOUT_MS: z.coerce.number().default(8_000),
  // everything for one customer message (reading it, TMS reads and writes) must fit in this; past it ops take over
  TURN_BUDGET_MS: z.coerce.number().default(25_000),
  // the model gets at most this share of the turn, so a slow model still leaves time for the TMS write
  LLM_SHARE_OF_TURN: z.coerce.number().default(0.5),
  TMS_BASE_URL: z.string().default("https://d2fx6o52qv8n2b.cloudfront.net"),
  TMS_API_KEY: z.string().optional(),
  TMS_RATE_PER_MIN: z.coerce.number().default(26),
  EVAL_HOOKS: bool,
  REMINDER_DELAY_MIN: z.coerce.number().default(120),
  SEND_WINDOW_START: z.string().default("07:00"),
  SEND_WINDOW_END: z.string().default("21:00"),
  CONSOLE_PASSWORD: z.string().optional(),
  // signs console sessions and customer chat links; random per boot when unset (sessions then end on restart)
  SESSION_SECRET: z.string().optional(),
  // cost model for "cost per rescued shipment" (assumptions, shown on the metrics page)
  USD_INR: z.coerce.number().default(85),
  MSG_COST_INR: z.coerce.number().default(0.12), // per outbound message, before GST
  GST_RATE: z.coerce.number().default(0.18),
  // voice calls in the browser. Speaking needs Rumik and/or Cartesia; listening needs Cartesia. No keys, no calls.
  VOICE_ENABLED: flag(true),
  RUMIK_API_KEY: z.string().optional(),
  CARTESIA_API_KEY: z.string().optional(),
  VOICE_RING_SEC: z.coerce.number().default(45),
  VOICE_MAX_CALL_SEC: z.coerce.number().default(240),
  VOICE_CALLS_PER_DAY: z.coerce.number().default(100),
  // the agent only places calls by itself inside these hours (IST)
  CALL_WINDOW_START: z.string().default("10:00"),
  CALL_WINDOW_END: z.string().default("21:00"),
  // public demo: visitors can create a sandbox NDR and chat with the agent as the customer
  DEMO_ENABLED: flag(true),
  // read the visitor's IP from X-Forwarded-For (set when running behind Render's proxy)
  TRUST_PROXY: flag(false),
  POLL_INTERVAL_SEC: z.coerce.number().default(60),
  // extra TMS keys to poll, comma separated (TMS_API_KEY is always included)
  TMS_API_KEYS: z.string().optional(),
  // background workers: NDR polling, reminders, reconciliation
  WORKERS: flag(true),
  POLL_ENABLED: flag(true),
  /** Longer than any turn can take (TURN_BUDGET_MS), so only turns cut off by a restart are picked up again. */
  RECOVER_AFTER_SEC: z.coerce.number().default(45),
  // how many new NDRs one poll may take in, so a 2,000-row backlog does not become 2,000 chats at once
  POLL_MAX_NEW_PER_CYCLE: z.coerce.number().default(20),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return schema.parse(env);
}

export const config = loadConfig();
