import pino from "pino";
import { config } from "../config.js";
import { redactForLog, scrubDeep } from "../agent/pii.js";

export const logger = pino({
  level: config.LOG_LEVEL,
  redact: {
    paths: ["req.headers.authorization", "headers.authorization", "*.apiKey", "*.api_key", "*.tms_api_key"],
    censor: "[redacted]",
  },
  hooks: {
    // every log call passes through the scrubber before it is serialised
    logMethod(args, method) {
      const clean = args.map((a) => (typeof a === "string" ? redactForLog(a) : scrubDeep(a)));
      return method.apply(this, clean as unknown as Parameters<typeof method>);
    },
  },
});
