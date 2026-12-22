import { createHash } from "node:crypto";
import { config } from "../config.js";
import { TmsClient } from "./client.js";

/** Short, stable id for an API key. The key itself is never used as an identifier. */
export const keyHash = (apiKey: string): string => createHash("sha256").update(apiKey).digest("hex").slice(0, 16);

/** One client per API key. The rate limiter is shared per key, so callers never exceed the TMS cap together. */
export function createTmsFactory(baseUrl = config.TMS_BASE_URL, ratePerMin = config.TMS_RATE_PER_MIN) {
  const cache = new Map<string, TmsClient>();
  return (apiKey: string): TmsClient => {
    let c = cache.get(apiKey);
    if (!c) {
      c = new TmsClient({ baseUrl, apiKey, ratePerMin });
      cache.set(apiKey, c);
    }
    return c;
  };
}
