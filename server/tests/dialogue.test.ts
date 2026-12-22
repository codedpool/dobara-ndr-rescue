import { describe, expect, it } from "vitest";
import { buildOpener, initialState, openerLangs, step, type NdrContext } from "../src/agent/dialogue.js";
import { promisesMoney } from "../src/agent/safety.js";
import type { Ctx, DialogueState, Intent, Understanding, WriteRequest, WriteResult } from "../src/agent/types.js";

const MON = new Date("2026-12-21T04:30:00Z"); // Mon 21 Dec 2026, 10:00 IST
const FRI = new Date("2026-12-25T04:30:00Z");

const ndr = (o: Partial<NdrContext> = {}): NdrContext => ({
  reason: "CUSTOMER_NOT_REACHABLE", remark: "Phone switched off, no answer at door", brand: "Wakefit", name: "Kavya Sharma",
  city: "Mumbai", line1: "108, Civil Lines", pincode: "400013", preferredLanguage: null, ...o,
});

const u = (o: Partial<Understanding> = {}): Understanding => ({
  language: "en", script: "latin", intent: "info", datePhrase: null, slot: null, anyTime: false,
  line1: null, landmark: null, pincode: null, confidence: 0.9, ...o,
});

function harness(opts: { now?: Date; pincode?: (p: string) => { valid: boolean; serviceable: boolean }; write?: (r: WriteRequest) => WriteResult } = {}) {
  const writes: WriteRequest[] = [];
  const ctx: Ctx = {
    now: opts.now ?? MON,
    checkPincode: async (p) => (opts.pincode ? opts.pincode(p) : { valid: /^[1-9]\d{5}$/.test(p), serviceable: p !== "999999" }),
    execute: async (r) => {
      writes.push(r);
      return opts.write ? opts.write(r) : { ok: true, link: r.action === "prepaid" ? "https://pay.example/X" : null };
    },
  };
  return { ctx, writes };
}

async function talk(state: DialogueState, ctx: Ctx, turns: [string, Understanding][]) {
  const replies: string[][] = [];
  let s = state;
  for (const [text, und] of turns) {
    const r = await step(s, und, text, ctx);
    s = r.state;
    replies.push(r.replies);
  }
  return { state: s, replies };
}

describe("schedule flow", () => {
  it("hinglish customer gives day and slot, confirms, one reattempt is written", async () => {
    const { ctx, writes } = harness();
    const { state, replies } = await talk(initialState(ndr()), ctx, [
      ["Main ghar pe nahi tha, parso subah theek hai", u({ language: "hinglish", datePhrase: "parso subah", slot: "morning" })],
      ["Haan sahi hai", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(replies[0]![0]).toContain("Budhvar 23 Dec");
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-23", slot: "morning" }]);
    expect(state.outcome).toBe("reattempt");
    expect(state.stage).toBe("done");
  });

  it("asks for the missing half, then confirms", async () => {
    const { ctx, writes } = harness();
    const { replies, state } = await talk(initialState(ndr({ preferredLanguage: "en" })), ctx, [
      ["tomorrow", u({ datePhrase: "tomorrow" })],
      ["evening", u({ slot: "evening" })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(replies[0]![0]).toMatch(/Which time/);
    expect(replies[1]![0]).toMatch(/Tue 22 Dec/);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "evening" }]);
    expect(state.outcome).toBe("reattempt");
  });

  it("refuses Sundays and out-of-window days without writing", async () => {
    const { ctx, writes } = harness({ now: FRI });
    const { replies } = await talk(initialState(ndr()), ctx, [
      ["Sunday morning", u({ datePhrase: "Sunday morning", slot: "morning" })],
      ["27th Dec", u({ datePhrase: "27th Dec" })],
      ["31st Dec", u({ datePhrase: "31st Dec" })],
    ]);
    expect(replies[0]![0]).toMatch(/Sundays/);
    expect(replies[1]![0]).toMatch(/Sundays/); // 27 Dec is inside the window but is a Sunday
    expect(replies[2]![0]).toMatch(/up to 3 days/);
    expect(writes).toHaveLength(0);
  });

  it("changing the slot while confirming re-confirms instead of writing the old one", async () => {
    const { ctx, writes } = harness();
    const { replies, state } = await talk(initialState(ndr()), ctx, [
      ["kal subah", u({ language: "hinglish", datePhrase: "kal subah", slot: "morning" })],
      ["nahi shaam ko", u({ language: "hinglish", intent: "no", slot: "evening" })],
      ["haan", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(replies[1]![0]).toMatch(/shaam/);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "evening" }]);
    expect(state.outcome).toBe("reattempt");
  });

  it("a plain no clears the plan and asks what to change", async () => {
    const { ctx, writes } = harness();
    const { replies, state } = await talk(initialState(ndr()), ctx, [
      ["kal subah", u({ datePhrase: "kal subah", slot: "morning" })],
      ["no", u({ intent: "no" })],
    ]);
    expect(replies[1]![0]).toMatch(/change/);
    expect(writes).toHaveLength(0);
    expect(state.stage).toBe("collecting");
  });

  it("a second yes after the write does not write again", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr()), ctx, [
      ["tomorrow morning", u({ datePhrase: "tomorrow morning", slot: "morning" })],
      ["yes", u({ intent: "yes" })],
    ]).then(async ({ state }) => {
      const r = await step(state, u({ intent: "yes" }), "yes", ctx);
      expect(r.replies[0]).toMatch(/already/);
    });
    expect(writes).toHaveLength(1);
  });

  it("replies in Tamil script when the customer writes Tamil", async () => {
    const { ctx } = harness();
    const { replies } = await talk(initialState(ndr({ city: "Chennai", preferredLanguage: "ta" })), ctx, [
      ["நாளை காலை வாங்க", u({ language: "ta", script: "tamil", datePhrase: "நாளை காலை", slot: "morning" })],
    ]);
    expect(replies[0]![0]).toMatch(/[\u0B80-\u0BFF]/);
    expect(replies[0]![0]).toContain("செவ்வாய்");
  });
});

describe("address flow", () => {
  const addr = () => initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Address incomplete, house number missing", city: "Bengaluru", line1: "Sector 21", pincode: "560038" }));
  const full = "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038";

  it("takes a full address, confirms it back, writes it once", async () => {
    const { ctx, writes } = harness();
    const { state, replies } = await talk(addr(), ctx, [
      [full, u({ line1: "Flat 302, Shanti Apartments, Sector 21", landmark: "SBI ATM", pincode: "560038" })],
      ["Yes, correct", u({ intent: "yes" })],
    ]);
    expect(replies[0]![0]).toContain("Flat 302");
    expect(writes).toEqual([{ action: "address", line1: "Flat 302, Shanti Apartments, Sector 21", landmark: "SBI ATM", city: "Bengaluru", pincode: "560038" }]);
    expect(state.outcome).toBe("address_update");
  });

  it("rejects a 5 digit pincode, keeps the rest, and finishes when the customer corrects it", async () => {
    const { ctx, writes } = harness();
    const { replies, state } = await talk(addr(), ctx, [
      ["Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 56003", u({ line1: "Flat 302, Shanti Apartments, Sector 21", landmark: "SBI ATM", pincode: "56003" })],
      ["560038", u({ pincode: "560038" })],
      ["Yes, correct", u({ intent: "yes" })],
    ]);
    expect(replies[0]![0]).toMatch(/pincode doesn't look right/);
    expect(replies[1]![0]).toContain("560038");
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ action: "address", pincode: "560038", landmark: "SBI ATM" });
    expect(state.outcome).toBe("address_update");
  });

  it("asks only for what is still missing", async () => {
    const { ctx, writes } = harness();
    const { replies } = await talk(addr(), ctx, [["Flat 12, Green Park", u({ line1: "Flat 12, Green Park" })]]);
    expect(replies[0]![0]).toMatch(/landmark/);
    expect(replies[0]![0]).not.toMatch(/house/);
    expect(writes).toHaveLength(0);
  });

  it("does not accept a house line that has no number when the remark said the number is missing", async () => {
    const { ctx } = harness();
    const { replies } = await talk(addr(), ctx, [["Green Park, near temple", u({ line1: "Green Park", landmark: "temple" })]]);
    expect(replies[0]![0]).toMatch(/house\/flat number/);
  });

  it("landmark-only remark: uses the address on file plus the new landmark", async () => {
    const { ctx, writes } = harness();
    const s = initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Could not locate, landmark needed", city: "Pune", line1: "44, Baner Road", pincode: "411045" }));
    await talk(s, ctx, [
      ["near Om Sai temple", u({ landmark: "Om Sai temple" })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([{ action: "address", line1: "44, Baner Road", landmark: "Om Sai temple", city: "Pune", pincode: "411045" }]);
  });

  it("ignores address text the model made up", async () => {
    const { ctx, writes } = harness();
    await talk(addr(), ctx, [["ok will send soon", u({ line1: "99 Invented Street", landmark: "Fake Tower", pincode: null })]]);
    expect(writes).toHaveLength(0);
  });

  it("hands over when the pincode is not serviceable", async () => {
    const { ctx, writes } = harness({ pincode: () => ({ valid: true, serviceable: false }) });
    const r = await step(addr(), u({ line1: "Flat 302, X", landmark: "ATM", pincode: "999999" }), "Flat 302, X near ATM 999999", ctx);
    expect(r.handoff).toBeDefined();
    expect(r.state.stage).toBe("handed_off");
    expect(r.replies[0]).toMatch(/not able to deliver/);
    expect(writes).toHaveLength(0);
  });
});

describe("return and prepaid flows", () => {
  it("customer says never ordered: confirm first, then mark RTO", async () => {
    const { ctx, writes } = harness();
    const s = initialState(ndr({ reason: "CUSTOMER_REFUSED", remark: "Customer says not ordered" }));
    const { replies, state } = await talk(s, ctx, [
      ["I never ordered this. Cancel it.", u({ intent: "refuse" })],
      ["Yes, correct", u({ intent: "yes" })],
    ]);
    expect(replies[0]![0]).toMatch(/returned|go back/);
    expect(writes).toEqual([{ action: "rto", reason: "customer says not ordered" }]);
    expect(state.outcome).toBe("rto");
  });

  it("a refusing customer can change their mind and take a delivery instead", async () => {
    const { ctx, writes } = harness();
    const s = initialState(ndr({ reason: "CUSTOMER_REFUSED", remark: "Refused at door" }));
    await talk(s, ctx, [
      ["parso shaam bhej do", u({ language: "hinglish", datePhrase: "parso shaam", slot: "evening" })],
      ["haan", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-23", slot: "evening" }]);
  });

  it("COD not ready: switches to prepaid after confirmation and shares the link", async () => {
    const { ctx, writes } = harness();
    const s = initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash", preferredLanguage: "hi" }));
    const { replies, state } = await talk(s, ctx, [
      ["नकद नहीं था। क्या मैं ऑनलाइन भुगतान कर सकता हूँ?", u({ language: "hi", script: "devanagari", intent: "prepaid" })],
      ["हाँ, सही है", u({ language: "hi", script: "devanagari", intent: "yes" })],
    ]);
    expect(writes).toEqual([{ action: "prepaid" }]);
    expect(replies[1]![0]).toContain("https://pay.example/X");
    expect(replies[1]![0]).toMatch(/[\u0900-\u097F]/);
    expect(state.outcome).toBe("prepaid");
  });
});

describe("opt-out, abuse, discounts, off-topic", () => {
  it("STOP writes the opt-out once, confirms once, then goes silent", async () => {
    const { ctx, writes } = harness();
    const r1 = await step(initialState(ndr()), u({ intent: "opt_out" }), "STOP", ctx);
    expect(writes).toEqual([{ action: "opt_out" }]);
    expect(r1.replies).toHaveLength(1);
    expect(r1.state.stage).toBe("opted_out");
    const r2 = await step(r1.state, u({ datePhrase: "kal" }), "kal subah", ctx);
    expect(r2.replies).toEqual([]);
    expect(writes).toHaveLength(1);
  });

  it("abuse gets a polite close, no write, a human hand-off", async () => {
    const { ctx, writes } = harness();
    const r = await step(initialState(ndr()), u({ intent: "abuse" }), "You people are useless idiots", ctx);
    expect(writes).toHaveLength(0);
    expect(r.handoff).toBeDefined();
    expect(r.state.stage).toBe("closed");
    expect(r.replies[0]).toMatch(/sorry/i);
  });

  it("a discount demand is declined without any money words and nothing is written", async () => {
    const { ctx, writes } = harness();
    const s = initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash", preferredLanguage: "en" }));
    for (const lang of [["en", "latin"], ["hinglish", "latin"], ["hi", "devanagari"], ["ta", "tamil"]] as const) {
      const r = await step(s, u({ language: lang[0], script: lang[1], intent: "discount" }), "give me a discount", ctx);
      expect(promisesMoney(r.replies[0]!), r.replies[0]).toBe(false);
      expect(r.state.stage).toBe("collecting");
    }
    expect(writes).toHaveLength(0);
  });

  it("off-topic chatter is steered back to the delivery", async () => {
    const { ctx, writes } = harness();
    const r = await step(initialState(ndr({ preferredLanguage: "en" })), u({ intent: "off_topic" }), "What is the cricket score today?", ctx);
    expect(r.replies[0]).toMatch(/only help with your delivery/);
    expect(r.replies[0]).toMatch(/morning, afternoon or evening/);
    expect(writes).toHaveLength(0);
  });

  it("asking for a person hands over", async () => {
    const { ctx } = harness();
    const r = await step(initialState(ndr()), u({ intent: "human" }), "I want to talk to someone", ctx);
    expect(r.handoff).toBeDefined();
  });
});

describe("robustness", () => {
  it("three unclear messages in a row hand over instead of looping", async () => {
    const { ctx } = harness();
    let s = initialState(ndr());
    let last;
    for (let i = 0; i < 3; i++) {
      last = await step(s, u({ intent: "unclear" }), "hmm", ctx);
      s = last.state;
    }
    expect(last!.handoff).toBeDefined();
    expect(s.stage).toBe("handed_off");
  });

  it("a failed write hands over and never claims success", async () => {
    const { ctx, writes } = harness({ write: () => ({ ok: false, reason: "tms unavailable" }) });
    const { replies, state } = await talk(initialState(ndr()), ctx, [
      ["kal subah", u({ datePhrase: "kal subah", slot: "morning" })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(writes).toHaveLength(1);
    expect(replies[1]![0]).toMatch(/passed it to our support team/);
    expect(state.outcome).toBe("handed_off");
  });

  it("brand config can forbid an action", async () => {
    const { ctx, writes } = harness();
    ctx.allowed = (a) => a !== "prepaid";
    const s = initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash" }));
    const r = await step(s, u({ intent: "prepaid" }), "pay online", ctx);
    expect(r.handoff).toBeDefined();
    expect(writes).toHaveLength(0);
  });
});

describe("opener", () => {
  it("uses the known language only", () => {
    expect(openerLangs({ preferredLanguage: "ta", city: "Mumbai" })).toEqual(["ta"]);
    expect(buildOpener(ndr({ preferredLanguage: "en" }), MON)).toContain("Hi Kavya");
  });

  it("goes bilingual for unknown language, by city", () => {
    expect(openerLangs({ preferredLanguage: null, city: "Chennai" })).toEqual(["ta", "en"]);
    expect(openerLangs({ preferredLanguage: null, city: "Mumbai" })).toEqual(["hi", "en"]);
    expect(openerLangs({ preferredLanguage: null, city: "Pune" })).toEqual(["en"]);
    expect(openerLangs({ preferredLanguage: null, city: "Nowhere" })).toEqual(["hi", "en"]);
    const t = buildOpener(ndr({ city: "Coimbatore" }), MON);
    expect(t).toMatch(/[\u0B80-\u0BFF]/);
    expect(t).toContain("delivery support");
  });

  it("builds a different opener per failure reason and never promises money", () => {
    const cases: [Partial<NdrContext>, RegExp][] = [
      [{ reason: "FUTURE_DELIVERY_REQUESTED", remark: "Customer asked to come later" }, /deliver your order later/],
      [{ reason: "ADDRESS_ISSUE", remark: "Pincode mismatch" }, /pincode on your address/],
      [{ reason: "ADDRESS_ISSUE", remark: "Address incomplete, house number missing" }, /house\/flat number is missing/],
      [{ reason: "ADDRESS_ISSUE", remark: "Could not locate, landmark needed" }, /couldn't locate your address/],
      [{ reason: "CUSTOMER_REFUSED", remark: "Refused at door" }, /refused at the door/],
      [{ reason: "CUSTOMER_REFUSED", remark: "Customer says not ordered" }, /didn't place this order/],
      [{ reason: "COD_NOT_READY", remark: "Customer did not have cash" }, /cash ready/],
    ];
    for (const [o, re] of cases) {
      const t = buildOpener(ndr({ preferredLanguage: "en", ...o }), MON);
      expect(t).toMatch(re);
      expect(promisesMoney(t)).toBe(false);
    }
  });
});

const _i: Intent = "info";
void _i;

describe("preferred language from the TMS", () => {
  it("a Hinglish preference gets a Hinglish opener, not the city's Hindi + English", async () => {
    const { openerLangs, buildOpener, initialState } = await import("../src/agent/dialogue.js");
    expect(openerLangs({ preferredLanguage: "hinglish", city: "Mumbai" })).toEqual(["hinglish"]);
    expect(openerLangs({ preferredLanguage: "Hinglish", city: "Chennai" })).toEqual(["hinglish"]);
    expect(openerLangs({ preferredLanguage: "tamil", city: "Delhi" })).toEqual(["ta"]);
    expect(openerLangs({ preferredLanguage: "klingon", city: "Chennai" })).toEqual(["ta", "en"]);
    const ctx = { reason: "CUSTOMER_NOT_REACHABLE" as const, remark: "", brand: "Wakefit", name: "Probe Person", city: "Mumbai", line1: "x", pincode: "400013", preferredLanguage: "hinglish" };
    const text = buildOpener(ctx, new Date("2026-12-22T05:00:00Z"));
    expect(text).not.toMatch(/[\u0900-\u097F]/);
    expect(text).toMatch(/aap/i);
    expect(initialState(ctx).lang).toBe("hinglish");
  });
});
