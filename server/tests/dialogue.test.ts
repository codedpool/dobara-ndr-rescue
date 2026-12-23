import { policySchema } from "../src/agent/brand.js";
import { describe, expect, it } from "vitest";
import { buildOpener, initialState, landmarkInAddress, openerLangs, step, swapHouseNumber, swapUnit, type NdrContext } from "../src/agent/dialogue.js";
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

  it("asks again after an unserviceable pincode, then hands over on a second one", async () => {
    const { ctx, writes } = harness({ pincode: (p: string) => ({ valid: true, serviceable: p !== "999999" && p !== "999998" }) });
    const first = await step(addr(), u({ line1: "Flat 302, X", landmark: "ATM", pincode: "999999" }), "Flat 302, X near ATM 999999", ctx);
    expect(first.handoff).toBeUndefined();
    expect(first.state.stage).toBe("collecting");
    expect(first.replies[0]).toMatch(/don't deliver to pincode 999999/);
    expect(first.state.slots).toMatchObject({ line1: "Flat 302, X", landmark: "ATM" });
    expect(first.state.slots.pincode).toBeUndefined();

    const second = await step(first.state, u({ pincode: "999998" }), "sorry 999998", ctx);
    expect(second.handoff).toBeDefined();
    expect(second.state.stage).toBe("handed_off");
    expect(second.replies[0]).toMatch(/not able to deliver/);
    expect(writes).toHaveLength(0);
  });

  it("keeps the house and landmark when the customer only corrects an unserviceable pincode", async () => {
    const { ctx, writes } = harness({ pincode: (p: string) => ({ valid: true, serviceable: p !== "411062" }) });
    const r = await talk(addr(), ctx, [
      ["House 9, Lane 4, Kharadi, behind Eon IT Park, 411062", u({ line1: "House 9, Lane 4, Kharadi", landmark: "Eon IT Park", pincode: "411062" })],
      ["my bad, it's 411014", u({ pincode: "411014" })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(r.state.outcome).toBe("address_update");
    expect(writes).toEqual([expect.objectContaining({ action: "address", line1: "House 9, Lane 4, Kharadi", landmark: "Eon IT Park", pincode: "411014" })]);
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
    ctx.policy = policySchema.parse({ actions: { prepaid: false } });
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

describe("the customer's need wins over the courier's reason", () => {
  it("an address NDR where the address is fine and the customer only wants another day", async () => {
    const { ctx, writes } = harness();
    const r = await talk(initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Could not locate, landmark needed" })), ctx, [
      ["address bilkul sahi hai bhai, bas main ghar pe nahi tha. kal dopahar bhej do", u({ language: "hinglish", datePhrase: "kal dopahar", slot: "afternoon" })],
      ["haan", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "afternoon" }]);
    expect(r.state.outcome).toBe("reattempt");
  });

  it("a not-reachable NDR where the customer has moved: the new address is taken", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr()), ctx, [
      ["I shifted last month. new one: 14, Shyam Vihar, Vaishali Nagar, near Amrapali Circle, 302021", u({ line1: "14, Shyam Vihar, Vaishali Nagar", landmark: "Amrapali Circle", pincode: "302021" })],
      ["yes pls", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ action: "address", line1: "14, Shyam Vihar, Vaishali Nagar", landmark: "Amrapali Circle", pincode: "302021" })]);
  });

  it("an address whose street sounds like a time of day is still an address", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr()), ctx, [
      ["new address 7, Malai Road, Sham Nagar, near Bus Depot, 400013", u({ line1: "7, Malai Road, Sham Nagar", landmark: "Bus Depot", pincode: "400013" })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ action: "address", line1: "7, Malai Road, Sham Nagar", pincode: "400013" })]);
  });

  it("any customer can ask to pay online, and restating it confirms", async () => {
    const { ctx, writes } = harness();
    const r = await talk(initialState(ndr()), ctx, [
      ["UPI pe kar dunga, link bhej do", u({ language: "hinglish", intent: "prepaid" })],
      ["haan bhejo link", u({ language: "hinglish", intent: "prepaid" })],
    ]);
    expect(writes).toEqual([{ action: "prepaid" }]);
    expect(r.state.outcome).toBe("prepaid");
  });

  it("restating a return confirms it", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ reason: "CUSTOMER_REFUSED", remark: "Refused at door" })), ctx, [
      ["galti se order ho gaya tha, nahi chahiye", u({ language: "hinglish", intent: "refuse" })],
      ["haan cancel kar do", u({ language: "hinglish", intent: "refuse" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ action: "rto" })]);
  });
});

describe("a stray model field never becomes an address", () => {
  it("a reschedule stays a reschedule when the model copies a word into line1 and landmark", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ preferredLanguage: "en" })), ctx, [
      ["Sorry I missed the call. Can you send it tomorrow?", u({ datePhrase: "tomorrow" })],
      ["afternoon mein bhejo bhai", u({ language: "hinglish", slot: "afternoon", line1: "bhai", landmark: "bhai" })],
      ["haan theek hai", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "afternoon" }]);
  });

  it("a day and time with a made-up street keeps to the schedule", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ preferredLanguage: "en" })), ctx, [
      ["Sorry I missed the call. Please come day after tomorrow evening.", u({ datePhrase: "day after tomorrow", slot: "evening", line1: "Sorry I missed the call", landmark: "call" })],
      ["Yes, correct", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-23", slot: "evening" }]);
  });

  it("on an address NDR a one-word line1 is not accepted as the house", async () => {
    const { ctx, writes } = harness();
    const r = await talk(initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Address incomplete, house number missing" })), ctx, [
      ["bhai near temple 400013", u({ line1: "bhai", landmark: "temple", pincode: "400013" })],
    ]);
    expect(r.state.pending).toBeNull();
    expect(writes).toEqual([]);
  });
});

describe("changing your mind while we confirm", () => {
  it("asked to confirm a return, the customer asks for a delivery instead: no return is ever written", async () => {
    const { ctx, writes } = harness();
    const r = await talk(initialState(ndr({ reason: "CUSTOMER_REFUSED", remark: "Refused at door" })), ctx, [
      ["Nahi chahiye, wapas le jao", u({ language: "hinglish", intent: "refuse" })],
      ["Ruko ruko, wife bol rahi hai chahiye. Kal shaam bhej do", u({ language: "hinglish", datePhrase: "Kal shaam", slot: "evening" })],
      ["haan", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(r.replies[1]![0]).toContain("Mangalvar 22 Dec");
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "evening" }]);
  });

  it("two times in one message with no clear pick: asks, never books the old one", async () => {
    const { ctx, writes } = harness();
    const r = await talk(initialState(ndr({ preferredLanguage: "en" })), ctx, [
      ["tomorrow morning pls", u({ datePhrase: "tomorrow", slot: "morning" })],
      ["actually make it afternoon, morning i have a meeting", u({ slot: null })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(r.replies[1]![0]).toMatch(/morning, afternoon or evening|time/i);
    expect(writes).toEqual([]);
  });

  it("two times in one message where the model picks one of them: re-confirms the new one", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ preferredLanguage: "en" })), ctx, [
      ["tomorrow morning pls", u({ datePhrase: "tomorrow", slot: "morning" })],
      ["actually make it afternoon, morning i have a meeting", u({ slot: "afternoon" })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "afternoon" }]);
  });

  it("a model that picks a time the customer did not mention is not believed", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ preferredLanguage: "en" })), ctx, [
      ["tomorrow morning pls", u({ datePhrase: "tomorrow", slot: "morning" })],
      ["actually make it afternoon, morning i have a meeting", u({ slot: "evening" })],
      ["yes", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([]);
  });
});

describe("correcting the house number after the read-back", () => {
  it("swaps only the number the customer corrects", () => {
    expect(swapHouseNumber("Flat 304, B Wing, Mahavir Heights", "No, flat is 403 not 304. Sorry")).toBe("Flat 403, B Wing, Mahavir Heights");
    expect(swapHouseNumber("Flat 304, B Wing", "not 304, it's 403")).toBe("Flat 403, B Wing");
    expect(swapHouseNumber("House 14, 2nd Cross", "14 nahi, 41")).toBe("House 41, 2nd Cross");
    expect(swapHouseNumber("House 14, 2nd Cross", "no, 41 not 99")).toBeNull();
    expect(swapHouseNumber("Flat 3/45, Bharathi St", "3/54 not 3/45")).toBe("Flat 3/54, Bharathi St");
  });

  it("re-reads the corrected address and writes it on yes", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Address incomplete, house number missing", preferredLanguage: "en" })), ctx, [
      ["It's Flat 304, B Wing, Mahavir Heights, Andheri East. Landmark Seepz gate no 3, pin 400093", u({ line1: "Flat 304, B Wing, Mahavir Heights, Andheri East", landmark: "Seepz gate no 3", pincode: "400093" })],
      ["No, flat is 403 not 304. Sorry", u({ intent: "no", line1: "flat is 403" })],
      ["Yes, now correct", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ action: "address", line1: "Flat 403, B Wing, Mahavir Heights, Andheri East", pincode: "400093" })]);
  });

  it("reads back the landmark without the customer's own 'near'", async () => {
    const { ctx } = harness();
    const r = await talk(initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Address incomplete, house number missing", preferredLanguage: "en" })), ctx, [
      ["No 9, Bharathi salai, Madipakkam, Ponniamman kovil pakkathula, 600091", u({ line1: "No 9, Bharathi salai, Madipakkam", landmark: "Ponniamman kovil pakkathula", pincode: "600091" })],
    ]);
    expect(r.state.pending).toMatchObject({ kind: "address", landmark: "Ponniamman kovil" });
  });

  it("never takes a landmark as the house line", async () => {
    const { ctx, writes } = harness();
    const r = await talk(initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Could not locate, landmark needed" })), ctx, [
      ["Near Kasturba Nagar railway station, 600020", u({ line1: "Near Kasturba Nagar railway station", landmark: "Kasturba Nagar railway station", pincode: "600020" })],
    ]);
    expect(r.state.pending && "line1" in r.state.pending ? r.state.pending.line1 : "").not.toMatch(/^near/i);
    expect(writes).toEqual([]);
  });
});

describe("pincodes as people type them", () => {
  it("a pincode-only correction keeps the house and landmark even when the model copies the message into them", async () => {
    const { ctx, writes } = harness({ pincode: (p: string) => ({ valid: true, serviceable: p !== "625009" }) });
    await talk(initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Pincode mismatch" })), ctx, [
      ["புது அட்ரஸ்: 3/45, Bharathi Street, SS Colony, Ponmeni bus stop அருகில், 625009", u({ language: "ta", script: "tamil", line1: "3/45, Bharathi Street, SS Colony", landmark: "Ponmeni bus stop", pincode: "625009" })],
      ["மன்னிக்கணும், சரியான பின்கோடு 625010", u({ language: "ta", script: "tamil", line1: "625010", landmark: "மன்னிக்கணும், சரியான பின்கோடு 625010", pincode: "625010" })],
      ["ஆமா", u({ language: "ta", script: "tamil", intent: "yes" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ action: "address", line1: "3/45, Bharathi Street, SS Colony", landmark: "Ponmeni bus stop", pincode: "625010" })]);
  });

  it("reads a pincode written with a space instead of falling back to the one on file", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Could not locate, landmark needed", pincode: "641001" })), ctx, [
      ["Brookefields mall pakkathula dhaan 🙏 no 17, Krishnasamy road, RS Puram, 641 002", u({ line1: "no 17, Krishnasamy road, RS Puram", landmark: "Brookefields mall", pincode: "641 002" })],
      ["👍", u({ intent: "yes" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ action: "address", pincode: "641002" })]);
  });
});

describe("keeping cash on delivery", () => {
  const LATE_MON = new Date("2026-12-21T17:52:00Z"); // Mon 21 Dec, 23:22 IST: today's slots are over

  it("'cod' and 'cod karungi' on a cash-not-ready NDR ask for a day, then book it", async () => {
    const { ctx, writes } = harness();
    const { replies, state } = await talk(initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash", preferredLanguage: "hinglish" })), ctx, [
      ["cod", u({ language: "hinglish", intent: "unclear" })],
      ["kal shaam", u({ language: "hinglish", datePhrase: "kal shaam", slot: "evening" })],
      ["haan", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(replies[0]![0]).toMatch(/cash on delivery hi rahega/);
    expect(writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "evening" }]);
    expect(state.outcome).toBe("reattempt");
  });

  it.each(["cod karungi", "COD", "cash dunga", "cash pe hi lunga", "I will pay cash", "नकद दूंगी", "கேஷ் தருகிறேன்"])("'%s' is keeping cash", async (text) => {
    const { ctx } = harness();
    const { replies, state } = await talk(initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash" })), ctx, [[text, u({ intent: "info" })]]);
    expect(state.clarify).toBe(0);
    expect(replies[0]![0]).toMatch(/cash on delivery|कैश ऑन डिलीवरी|கேஷ் ஆன் டெலிவரி/i);
  });

  it.each(["cash nahi hai", "no cash right now", "cash is not ready", "कैश नहीं है", "cashback milega?"])("'%s' is not keeping cash", async (text) => {
    const { ctx } = harness();
    const { replies } = await talk(initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash" })), ctx, [[text, u({ intent: "unclear" })]]);
    expect(replies[0]![0]).not.toMatch(/cash on delivery hi|stays cash on delivery/i);
  });

  it("switching back to cash while confirming online payment asks for a day instead of sending a link", async () => {
    const { ctx, writes } = harness();
    const { replies, state } = await talk(initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash", preferredLanguage: "en" })), ctx, [
      ["online pay karunga", u({ intent: "prepaid" })],
      ["actually no, cod only", u({ intent: "no" })],
    ]);
    expect(writes).toEqual([]);
    expect(state.pending).toBeNull();
    expect(replies[1]![0]).toMatch(/stays cash on delivery/);
  });

  it("'yes, online instead of cash' still confirms online payment", async () => {
    const { ctx, writes } = harness();
    await talk(initialState(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash", preferredLanguage: "en" })), ctx, [
      ["online pay karunga", u({ intent: "prepaid" })],
      ["yes, online instead of cash", u({ intent: "yes" })],
    ]);
    expect(writes.map((w) => w.action)).toEqual(["prepaid"]);
  });

  it("late at night, today is not offered and 'aaj' is turned down", async () => {
    const { ctx, writes } = harness({ now: LATE_MON });
    const opener = buildOpener(ndr({ reason: "COD_NOT_READY", remark: "Customer did not have cash", preferredLanguage: "hinglish" }), LATE_MON);
    expect(opener).not.toContain("21 Dec");
    expect(opener).toContain("22 Dec");
    const { replies } = await talk(initialState(ndr({ preferredLanguage: "hinglish" })), ctx, [
      ["aaj shaam", u({ language: "hinglish", datePhrase: "aaj shaam", slot: "evening" })],
    ]);
    expect(replies[0]![0]).toMatch(/nikal chuka/);
    expect(replies[0]![0]).not.toContain("21 Dec");
    expect(writes).toEqual([]);
  });

  it("before 21:00 today is still on offer", async () => {
    const opener = buildOpener(ndr({ preferredLanguage: "en" }), new Date("2026-12-21T14:00:00Z")); // 19:30 IST
    expect(opener).toContain("21 Dec");
  });
});

describe("address parts as people really send them", () => {
  const start = () => initialState(ndr({ reason: "ADDRESS_ISSUE", remark: "Could not locate, landmark needed", city: "Chennai", preferredLanguage: "ta" }));

  it("a 'no' is never read as a landmark, and a corrected flat keeps its street", async () => {
    const { ctx, writes } = harness();
    await talk(start(), ctx, [
      ["Flat 7A, Ganga Apartments, 3rd Main Road, Adyar, Park Hospital அருகில், 600020", u({ language: "ta", line1: "Flat 7A, Ganga Apartments, 3rd Main Road, Adyar", landmark: "Park Hospital", pincode: "600020" })],
      ["இல்லை, flat 7B", u({ language: "ta", intent: "no", line1: "flat 7B", landmark: "இல்லை" })],
      ["ஆமா", u({ language: "ta", intent: "yes" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ line1: "Flat 7B, Ganga Apartments, 3rd Main Road, Adyar", landmark: "Park Hospital", pincode: "600020" })]);
  });

  it("finds the landmark inside the address instead of asking for it again", async () => {
    const { ctx, writes } = harness();
    await talk(start(), ctx, [
      ["Reliance Fresh ke saamne wali building, flat 12, Rose Park, 411014", u({ language: "hinglish", line1: "Reliance Fresh ke saamne wali building, flat 12, Rose Park", pincode: "411014" })],
      ["haan", u({ language: "hinglish", intent: "yes" })],
    ]);
    expect(writes).toEqual([expect.objectContaining({ action: "address", landmark: "Reliance Fresh", pincode: "411014" })]);
  });

  it("landmarkInAddress", () => {
    expect(landmarkInAddress("12 Gandhi Street, near the old water tank, 600020")).toBe("old water tank");
    expect(landmarkInAddress("मकान 14, शिव मंदिर के पास, 226001")).toBe("शिव मंदिर");
    expect(landmarkInAddress("House 9, mere ghar ke paas aao")).toBeNull();
    expect(landmarkInAddress("Flat 12, Rose Park, 411014")).toBeNull();
  });

  it("swaps the flat only when the correction is just a flat", () => {
    expect(swapUnit("Flat 2C, Lake View, 4th Street", "flat 2D")).toBe("Flat 2D, Lake View, 4th Street");
    expect(swapUnit("Flat No. 18, Lake View", "flat no 81")).toBe("Flat No. 81, Lake View");
    expect(swapUnit("Flat 2C, Lake View", "flat 9, Hill Top, 2nd Street")).toBeNull();
    expect(swapUnit("12 Gandhi Street", "flat 9")).toBeNull();
    expect(swapHouseNumber("Flat 7C, Lake View", "flat 7D. 7C இல்லை")).toBe("Flat 7D, Lake View");
    expect(swapHouseNumber("Flat 304, B Wing", "403, 304 nahi")).toBe("Flat 403, B Wing");
  });
});
