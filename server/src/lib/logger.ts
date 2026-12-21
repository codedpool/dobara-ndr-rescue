import pino from "pino";
import { config } from "../config.js";

export const logger = pino({
  level: config.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "headers.authorization",
      "*.apiKey",
      "*.api_key",
      "*.tms_api_key",
      "*.phone",
      "*.customer_phone",
    ],
    censor: "[redacted]",
  },
});
