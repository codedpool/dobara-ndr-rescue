import pino from "pino";
import { config } from "../config.js";
import { redactForLog, scrubDeep } from "../agent/pii.js";

/** The app logger. Every call is scrubbed of phones, emails, ids and address fields before it is written. */
export function createLogger(destination?: pino.DestinationStream) {
  const options: pino.LoggerOptions = {
    level: config.LOG_LEVEL,
    redact: {
      paths: ["req.headers.authorization", "headers.authorization", "*.apiKey", "*.api_key", "*.tms_api_key"],
      censor: "[redacted]",
    },
    hooks: {
      logMethod(args, method) {
        const clean = args.map((a) => (typeof a === "string" ? redactForLog(a) : scrubDeep(a)));
        return method.apply(this, clean as unknown as Parameters<typeof method>);
      },
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

export const logger = createLogger();
