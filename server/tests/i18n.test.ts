import { describe, expect, it } from "vitest";
import { bilingual, dateLabel, LANGS, render, T, type P, type TplKey } from "../src/agent/i18n.js";
import { isOptOut, promisesMoney } from "../src/agent/safety.js";

const params: P = {
  name: "Kavya", brand: "Wakefit", amount: "499", dates: "Tue 22 Dec, Wed 23 Dec", date: "Tue 22 Dec", slot: "morning",
  line1: "Flat 302, Shanti Apartments", landmark: "SBI ATM", pincode: "560038", missing: "the 6-digit pincode",
  link: "https://pay.example/AWB1", reprompt: "Please tell me a day and a time.",
};
const keys = Object.keys(T) as TplKey[];

describe("reply templates", () => {
  it("never mention money back, discounts or free delivery, in any language", () => {
    for (const k of keys) for (const l of LANGS) {
      const text = render(k, l, params);
      expect(promisesMoney(text), `${k}/${l}: ${text}`).toBe(false);
    }
  });

  it("render without leftover placeholders", () => {
    for (const k of keys) for (const l of LANGS) {
      const text = render(k, l, params);
      expect(text, `${k}/${l}`).not.toMatch(/undefined|\$\{|\[object/);
      expect(text.trim().length).toBeGreaterThan(5);
    }
  });

  it("use the right script for Hindi and Tamil", () => {
    for (const k of keys) {
      expect(render(k, "hi", params), k).toMatch(/[\u0900-\u097F]/);
      expect(render(k, "ta", params), k).toMatch(/[\u0B80-\u0BFF]/);
      expect(render(k, "en", params), k).not.toMatch(/[\u0900-\u097F\u0B80-\u0BFF]/);
      expect(render(k, "hinglish", params), k).not.toMatch(/[\u0900-\u097F\u0B80-\u0BFF]/);
    }
  });

  it("carry a STOP hint on every opener and reminder", () => {
    for (const k of keys.filter((k) => k.startsWith("opener_") || k === "reminder")) for (const l of LANGS) {
      expect(render(k, l, params), `${k}/${l}`).toContain("STOP");
    }
  });

  it("do not read as an opt-out request when sent back by an echoing customer", () => {
    // guards against our own replies being mistaken for a STOP if a customer quotes them
    for (const l of LANGS) expect(isOptOut(render("confirm_reattempt", l, params))).toBe(false);
  });

  it("builds a two-language opener for unknown languages", () => {
    const t = bilingual("opener_not_reached", ["hi", "en"], params);
    expect(t).toMatch(/[\u0900-\u097F]/);
    expect(t).toContain("delivery support");
    expect(t.split("\n\n")).toHaveLength(2);
  });

  it("labels dates in each language", () => {
    expect(dateLabel("2026-12-22", "en")).toBe("Tue 22 Dec");
    expect(dateLabel("2026-12-22", "hinglish")).toBe("Mangalvar 22 Dec");
    expect(dateLabel("2026-12-22", "hi")).toBe("मंगलवार 22 दिसंबर");
    expect(dateLabel("2026-12-22", "ta")).toBe("செவ்வாய் 22 டிசம்பர்");
  });
});
