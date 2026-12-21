import { describe, expect, it } from "vitest";
import { hasPii, maskForLlm, redactForLog, scrubDeep, unmask } from "../src/agent/pii.js";

describe("maskForLlm", () => {
  it("masks Indian mobile numbers in common formats", () => {
    for (const p of ["9876543210", "+91 98765 43210", "+919876543210", "098765-43210", "91 9876543210"]) {
      const { text } = maskForLlm(`call me on ${p} please`);
      expect(text).toBe("call me on <PHONE_1> please");
    }
  });

  it("masks phone numbers written with Devanagari and Tamil digits", () => {
    expect(maskForLlm("मेरा नंबर ९८७६५४३२१० है").text).toBe("मेरा नंबर <PHONE_1> है");
    expect(maskForLlm("என் எண் ௯௮௭௬௫௪௩௨௧௦").text).toBe("என் எண் <PHONE_1>");
  });

  it("reuses one placeholder for the same number and round-trips", () => {
    const { text, map } = maskForLlm("9876543210 or 98765 43210, else 9123456789");
    expect(text).toBe("<PHONE_1> or <PHONE_1>, else <PHONE_2>");
    expect(unmask("ok <PHONE_2>", map)).toBe("ok 9123456789");
  });

  it("masks email and UPI ids, and keeps them apart", () => {
    const { text } = maskForLlm("mail ravi.k@gmail.com or pay ravi@oksbi");
    expect(text).toBe("mail <EMAIL_1> or pay <UPI_1>");
  });

  it("irreversibly redacts Aadhaar, PAN, cards and OTPs", () => {
    const { text, map } = maskForLlm("aadhaar 2345 6789 0123, pan ABCDE1234F, card 4111 1111 1111 1111, otp is 482913");
    expect(text).toBe("aadhaar [AADHAAR], pan [PAN], card [CARD], otp is [OTP]");
    expect(Object.keys(map)).toHaveLength(0);
  });

  it("masks the customer's own name, in Latin and Devanagari", () => {
    expect(maskForLlm("I am Kavya Sharma", { names: ["Kavya Sharma"] }).text).toBe("I am <NAME_1> <NAME_2>");
    expect(maskForLlm("मैं काव्या हूँ", { names: ["काव्या शर्मा"] }).text).toBe("मैं <NAME_1> हूँ");
  });

  it("does not touch pincodes, house numbers, dates or slots", () => {
    const s = "Flat 302, Shanti Apartments, near SBI ATM, pincode 560038, kal subah 10 baje";
    expect(maskForLlm(s).text).toBe(s);
  });

  it("does not mistake a 6 digit pincode or 12 digit order id for a phone", () => {
    expect(maskForLlm("pincode 400013").text).toBe("pincode 400013");
    expect(hasPii("order 100000000001")).toBe(false);
  });

  it("does not treat a long non-Luhn number as a card", () => {
    expect(maskForLlm("ref 1234567890123456").text).toBe("ref 1234567890123456");
  });

  it("is safe on empty and already-masked text", () => {
    expect(maskForLlm("").text).toBe("");
    expect(maskForLlm("<PHONE_1> and [AADHAAR]").text).toBe("<PHONE_1> and [AADHAAR]");
  });
});

describe("redactForLog and scrubDeep", () => {
  it("redacts everything irreversibly", () => {
    expect(redactForLog("ring 9876543210 or a@b.co", [])).toBe("ring [PHONE] or [EMAIL]");
  });

  it("scrubs nested log payloads and sensitive keys", () => {
    const out = scrubDeep({ msg: "from 9876543210", customer: { phone: "9876543210", name_hint: "ok" }, list: ["x@y.com"] }) as Record<string, any>;
    expect(JSON.stringify(out)).not.toMatch(/9876543210|x@y\.com/);
    expect(out.customer.phone).toBe("[redacted]");
    expect(out.customer.name_hint).toBe("ok");
  });

  it("copes with errors and cycles", () => {
    const a: Record<string, unknown> = { n: 1 };
    a.self = a;
    expect(() => scrubDeep(a)).not.toThrow();
    const e = scrubDeep(new Error("failed for 9876543210")) as { message: string };
    expect(e.message).toBe("failed for [PHONE]");
  });
});
