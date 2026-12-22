import { describe, expect, it } from "vitest";
import { initialState } from "../src/agent/dialogue.js";
import { cleanField, costOf, reconcileIntent, fastConfirm, heuristicUnderstand, overBudget, seedLlmSpend, understand } from "../src/agent/understand.js";
import type { DialogueState } from "../src/agent/types.js";

const NOW = new Date("2026-12-21T04:30:00Z");
const confirming = (): DialogueState => ({
  ...initialState({ reason: "CUSTOMER_NOT_REACHABLE", remark: "", brand: "B", name: "Kavya", city: "Mumbai", line1: "x", pincode: "400013", preferredLanguage: null }),
  stage: "confirming",
  pending: { kind: "prepaid" },
});

describe("cleanField", () => {
  it("drops the junk the model puts in nullable strings", () => {
    for (const v of [null, "", "  ", "null", "NULL", ":null,", ".", "null?", "None", "n/a", '"null"', "-", "..."]) expect(cleanField(v), String(v)).toBeNull();
  });
  it("keeps real values", () => {
    expect(cleanField(" Flat 302, Shanti Apartments ")).toBe("Flat 302, Shanti Apartments");
    expect(cleanField("560038")).toBe("560038");
    expect(cleanField("கடை அருகில்")).toBe("கடை அருகில்");
    expect(cleanField("Nullarbor Road")).toBe("Nullarbor Road");
  });
});

describe("fastConfirm", () => {
  it("reads plain yes and no answers in four languages without a model", () => {
    for (const t of ["Yes, correct", "yes", "Haan sahi hai", "haan", "हाँ, सही है", "ठीक है", "ஆம், சரி", "சரி", "OK", "correct."]) expect(fastConfirm(t, confirming())?.intent, t).toBe("yes");
    for (const t of ["no", "Nahi", "नहीं", "இல்லை", "wrong"]) expect(fastConfirm(t, confirming())?.intent, t).toBe("no");
    // stacked and emoji confirmations from the held-out sets
    for (const t of ["s sari", "ok ok", "haan ji theek hai", "ஆமா சரி", "seri seri", "👍", "yes pls", "done"]) expect(fastConfirm(t, confirming())?.intent, t).toBe("yes");
    for (const t of ["haan but evening", "ok not tomorrow", "hai"]) expect(fastConfirm(t, confirming())?.intent, t).not.toBe("yes");
  });
  it("only applies while waiting for a confirmation", () => {
    const s = { ...confirming(), stage: "collecting" as const };
    expect(fastConfirm("yes", s)).toBeNull();
  });
  it("leaves anything longer to the model", () => {
    for (const t of ["yes but make it evening", "haan par parso", "no, the address is Flat 3"]) expect(fastConfirm(t, confirming()), t).toBeNull();
  });
  it("sets language from script", () => {
    expect(fastConfirm("ஆம், சரி", confirming())).toMatchObject({ language: "ta", script: "tamil" });
    expect(fastConfirm("हाँ, सही है", confirming())).toMatchObject({ language: "hi", script: "devanagari" });
    expect(fastConfirm("Haan sahi hai", confirming())).toMatchObject({ language: "hinglish" });
  });
});

describe("heuristicUnderstand (fallback when no model)", () => {
  const h = (t: string) => heuristicUnderstand(t, { now: NOW });
  it("recognises the common intents", () => {
    expect(h("STOP").intent).toBe("opt_out");
    expect(h("You people are useless idiots").intent).toBe("abuse");
    expect(h("Discount do toh le lunga").intent).toBe("discount");
    expect(h("I never ordered this. Cancel it.").intent).toBe("refuse");
    expect(h("kal subah").intent).toBe("info");
    expect(h("kal subah").slot).toBe("morning");
    expect(h("pincode 560038").pincode).toBe("560038");
  });
  it("detects language from script", () => {
    expect(h("कल शाम को").language).toBe("hi");
    expect(h("நாளை காலை").language).toBe("ta");
  });
});

describe("costOf", () => {
  it("prices a call from token counts", () => {
    expect(costOf("gpt-6-luna", 1000, 0, 100)).toBeCloseTo(0.00015, 6);
    expect(costOf("gpt-6-luna", 1000, 1000, 0)).toBeLessThan(costOf("gpt-6-luna", 1000, 0, 0));
  });
});

describe("spend cap", () => {
  it("stops calling the model once the budget is used up and falls back to rules", async () => {
    seedLlmSpend(1000);
    expect(overBudget()).toBe(true);
    const r = await understand("kal subah", { ...confirming(), stage: "collecting", pending: null }, { now: NOW });
    expect(r.source).toBe("fallback");
    expect(r.usage).toBeNull();
    expect(r.understanding.slot).toBe("morning");
    seedLlmSpend(0);
  });
});

describe("reconcileIntent", () => {
  it("an abusive 'stop bothering me' is abuse, not an opt-out, unless STOP is explicit", () => {
    expect(reconcileIntent("तुम लोग बेकार हो, परेशान मत करो।", "opt_out")).toBe("abuse");
    expect(reconcileIntent("you are useless idiots, don't bother me", "opt_out")).toBe("abuse");
    expect(reconcileIntent("please don't disturb me anymore", "opt_out")).toBe("opt_out");
    expect(reconcileIntent("STOP you idiots", "opt_out")).toBe("opt_out");
    expect(reconcileIntent("kal subah", "info")).toBe("info");
  });
});

describe("tap-to-answer buttons", () => {
  it("every button text is read as the answer it stands for, without the model", async () => {
    const { QUICK_REPLIES } = await import("../src/agent/i18n.js");
    for (const [yes, no] of Object.values(QUICK_REPLIES)) {
      expect(fastConfirm(yes, confirming())?.intent, yes).toBe("yes");
      expect(fastConfirm(no, confirming())?.intent, no).toBe("no");
    }
  });
});
