import { describe, expect, it } from "vitest";
import pino from "pino";
import { redactForLog, scrubDeep } from "../src/agent/pii.js";

// same hook as src/lib/logger.ts, writing to memory so we can inspect the output
function memoryLogger() {
  const lines: string[] = [];
  const log = pino(
    {
      hooks: {
        logMethod(args, method) {
          const clean = args.map((a) => (typeof a === "string" ? redactForLog(a) : scrubDeep(a)));
          return method.apply(this, clean as unknown as Parameters<typeof method>);
        },
      },
    },
    { write: (s: string) => void lines.push(s) },
  );
  return { log, lines };
}

describe("logger scrubbing", () => {
  it("keeps phones, emails and addresses out of log lines", () => {
    const { log, lines } = memoryLogger();
    log.info({ customer: { phone: "9876543210", name: "Ravi" }, address: { line1: "12 MG Road" } }, "reply to 9876543210 failed");
    log.error(new Error("could not reach 9123456789"));
    const all = lines.join("\n");
    expect(all).not.toMatch(/9876543210|9123456789|12 MG Road/);
    expect(all).toContain("[PHONE]");
  });
});
