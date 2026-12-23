import { describe, expect, it } from "vitest";
import { parseDay, parseSlot } from "../src/agent/dates.js";
import { initialState, readPincode, step, swapPart, type NdrContext } from "../src/agent/dialogue.js";
import { isOptOut } from "../src/agent/safety.js";
import type { Ctx, Understanding } from "../src/agent/types.js";
import { fastConfirm, leadingYes } from "../src/agent/understand.js";

/** How people really say days, times, yes and corrections. Clock: Monday 21 Dec 2026, 10:00 IST. */
const MON = new Date("2026-12-21T04:30:00Z");
const day = (t: string) => { const d = parseDay(t, MON); return d.ok ? d.date.slice(8) : d.reason; };

const base = { language: "en", script: "latin", intent: "info", datePhrase: null, slot: null, anyTime: false, line1: null, landmark: null, pincode: null, confidence: 0.9 } as const;
const u = (o: Partial<Understanding> = {}): Understanding => ({ ...base, ...o });
const ndr: NdrContext = { reason: "CUSTOMER_NOT_REACHABLE", remark: "", brand: "Wakefit", name: "Kavya Sharma", city: "Mumbai", line1: "108, Civil Lines", pincode: "400013", preferredLanguage: "en" };
const ctx: Ctx = { now: MON, codAmount: 1499, checkPincode: async () => ({ valid: true, serviceable: true }), execute: async () => ({ ok: true }) };

describe("days", () => {
  it.each([
    ["guru ko shaam mein", "24"], ["mangal ko bhejna", "22"], ["मंगल को दोपहर में", "22"], ["budh ke din aana", "23"],
    ["naalannaiku anuppunga", "23"], ["naalaannikku", "23"], ["நாளன்னைக்கு வாங்க", "23"], ["naalaikku", "22"],
    ["xmas eve is fine", "24"], ["tonight works", "21"], ["tom morning", "22"], ["budh rakh lo", "23"], ["kal aana, 3-4 ke beech", "22"], ["deliver on christmas", "out_of_window"],
  ])("%s", (t, want) => expect(day(t)).toBe(want));

  it.each(["guru bhai kab aaoge", "mangal pandey road", "some time later", "before christmas please", "we are on the 2nd floor", "27th main road", "between 5-6 in the evening"])("no day in: %s", (t) => {
    expect(day(t)).toBe("none");
  });
});

describe("times of day", () => {
  it.each([
    ["7 baje aa jao", "evening"], ["6 mani ku", "evening"], ["10 baje", "morning"], ["after 6 works", "evening"], ["before 11", "morning"], ["11ish", "morning"],
    ["lunch time", "afternoon"], ["before lunch", "morning"], ["office ke baad", "evening"], ["sayanthram", "evening"],
  ])("%s", (t, want) => expect(parseSlot(t)).toBe(want));
  it.each(["after 2 days", "by 24 dec", "flat 12"])("no time in: %s", (t) => expect(parseSlot(t)).toBeNull());
});

describe("yes while we wait for one", () => {
  const waiting = { ...initialState(ndr), stage: "confirming" as const, pending: { kind: "prepaid" as const } };
  it.each(["hmm ok", "yea", "ok good", "haan bhai kar do", "yes do it", "mm seri", "ம்ம்", "ab theek hai", "हाँ भाई ठीक है", "done sir", "ok thanks"])("%s", (t) => expect(fastConfirm(t, waiting)?.intent).toBe("yes"));
  it.each(["hmm", "do", "now", "thanks", "same", "ok but not tomorrow", "yes but evening"])("not enough: %s", (t) => expect(fastConfirm(t, waiting)?.intent).not.toBe("yes"));
});

describe("STOP in passing", () => {
  it.each(["Stop please. I am fed up", "please opt me out", "no more messages please", "mujhe msg nahi chahiye", "mera number delete karo", "msg ellam niruthunga", "enakku edhuvum anuppa vendam", "मुझे मैसेज नहीं चाहिए"])("%s", (t) => expect(isOptOut(t)).toBe(true));
  it.each(["msg nahi aaya", "the bus stop is near", "naalai anuppa vendam", "parcel anuppa vendam", "stop at the gate and call me", "no more delays please", "Stop. Send it tomorrow instead"])("not a STOP: %s", (t) => expect(isOptOut(t)).toBe(false));
});

describe("corrections to an address", () => {
  it.each([
    ["Shop 4, 2nd floor, Rani Plaza", "2nd floor nahi, 3rd floor kar do", "Shop 4, 3rd floor, Rani Plaza"],
    ["पहली मंज़िल, 9/2, राम गली", "पहली नहीं दूसरी मंज़िल है", "दूसरी मंज़िल, 9/2, राम गली"],
    ["Plot 5, Anna Nagar, Trichy", "Anna Nagar illa, KK Nagar maathunga", "Plot 5, KK Nagar, Trichy"],
    ["Flat 3, East Wing, Lake View", "West Wing not East Wing", "Flat 3, West Wing, Lake View"],
  ])("%s + %s", (line, said, want) => expect(swapPart(line, said)).toBe(want));
  it.each(["nahi, kal aana", "ghar pe nahi hoon, shaam ko aao", "not correct", "Lake View nahi"])("leaves the address alone: %s", (t) => expect(swapPart("Flat 3, East Wing, Lake View", t)).toBeNull());

  it("a pincode with its spaces in the wrong place", () => {
    expect(readPincode("Karol Bagh, 1100 05", u()).pincode).toBe("110005");
    expect(readPincode("flat 12 3456, Karol Bagh", u()).pincode).toBeNull();
  });
});

describe("a day only the model can read", () => {
  const say = (day: string | null, datePhrase: string, text: string) => step(initialState(ndr), u({ datePhrase, day, slot: "evening" }), text, ctx);
  it("is taken from the days on offer and read back", async () => {
    const r = await say("2026-12-24", "the night Santa comes", "come the night Santa comes");
    expect(r.state.pending).toMatchObject({ kind: "reattempt", date: "2026-12-24" });
    expect(r.replies[0]).toMatch(/Thu 24 Dec.*Is that correct/);
  });
  it("is ignored when it is not on offer, not in the message, or when our own parser reads the words", async () => {
    expect((await say("2026-12-28", "some other week", "come some other week")).state.pending).toBeNull();
    expect((await say("2026-12-24", "Thursday", "come whenever, evening")).state.pending).toBeNull();
    expect((await say("2026-12-24", "tomorrow", "come tomorrow")).state.pending).toMatchObject({ date: "2026-12-22" });
    expect((await say("2026-12-24", "evening 7 baje", "evening 7 baje")).state.pending).toBeNull();
  });
});

describe("what is already known stays known", () => {
  it("a guess by the model never replaces a day the customer gave", async () => {
    const one = await step(initialState(ndr), u({ datePhrase: "Thursday" }), "Thursday", ctx);
    const two = await step(one.state, u({ datePhrase: "once the kids are at school", day: "2026-12-21", slot: "morning" }), "once the kids are at school, by 10 am", ctx);
    expect(two.state.pending).toMatchObject({ date: "2026-12-24", slot: "morning" });
    const three = await step(two.state, u({ datePhrase: "that day", day: "2026-12-21" }), "that day only", ctx);
    expect(three.state.pending ?? three.state.slots).toMatchObject({ date: "2026-12-24" });
  });
  it("an apology is not a landmark", async () => {
    const addr = initialState({ ...ndr, reason: "ADDRESS_ISSUE", remark: "Pincode mismatch", preferredLanguage: "ta" });
    const one = await step(addr, u({ language: "ta", line1: "Plot 3, KK Nagar", landmark: "Post Office", pincode: "62501" }), "Plot 3, KK Nagar, Post Office அருகில், பின்கோடு 62501", ctx);
    const two = await step(one.state, u({ language: "ta", landmark: "மன்னிக்கவும்", pincode: "625010" }), "மன்னிக்கவும், 625010", ctx);
    expect(two.state.pending).toMatchObject({ line1: "Plot 3, KK Nagar", landmark: "Post Office", pincode: "625010" });
  });
  it("a corrected pincode or a time is not a house", async () => {
    const addr = initialState({ ...ndr, reason: "ADDRESS_ISSUE", remark: "Pincode mismatch" });
    const one = await step(addr, u({ line1: "B-9, Sector 4, Rohini", landmark: "Metro Walk", pincode: "11008" }), "B-9, Sector 4, Rohini, near Metro Walk, pin 11008", ctx);
    const two = await step(one.state, u({ line1: "oops 110085", pincode: "110085" }), "oops 110085", ctx);
    expect(two.state.pending).toMatchObject({ line1: "B-9, Sector 4, Rohini", pincode: "110085" });
    const day = await step(initialState(ndr), u({ datePhrase: "Thursday" }), "Thursday", ctx);
    const time = await step(day.state, u({ line1: "office mudinju 7 ku", landmark: "office", slot: "evening" }), "office mudinju 7 ku", ctx);
    expect(time.state.pending).toMatchObject({ kind: "reattempt", date: "2026-12-24", slot: "evening" });
  });
});

describe("questions get an answer", () => {
  it("how much, then the question again, without counting towards the hand-over", async () => {
    const r = await step(initialState(ndr), u({ intent: "unclear" }), "how much do i have to pay?", ctx);
    expect(r.replies[0]).toMatch(/₹1,499.*Please tell me a day/);
    expect(r.replies[0]).not.toMatch(/Sorry/);
    expect(r.state.clarify).toBe(0);
  });
  it("answers and acts when the message has both", async () => {
    const r = await step(initialState(ndr), u({ datePhrase: "tomorrow", slot: "evening" }), "is this a scam? anyway come tomorrow evening", ctx);
    expect(r.replies[0]).toMatch(/Wakefit.*never ask you for an OTP.*Tue 22 Dec, evening/);
    expect(r.state.pending).toMatchObject({ kind: "reattempt" });
  });
  it("a time question is not a price question", async () => {
    const r = await step(initialState({ ...ndr, preferredLanguage: "hinglish" }), u({ language: "hinglish", intent: "unclear" }), "kitne baje aaoge", ctx);
    expect(r.replies[0]).not.toContain("₹");
  });
});

describe("without a model, a yes with more words after it", () => {
  const pending = { kind: "reattempt" as const, date: "2026-12-22", slot: "evening" as const };
  const waiting = { ...initialState(ndr), stage: "confirming" as const, pending };
  it.each(["haan bhej dena us time", "aama pannunga", "yes please come then", "haan kal shaam pakka", "சரி வாங்க"])("%s", (t) => expect(leadingYes(t, waiting, MON)?.intent).toBe("yes"));
  it.each(["haan par parso", "ok but call me", "yes thursday", "haan subah", "bhej do", "nahi"])("not a yes to this: %s", (t) => expect(leadingYes(t, waiting, MON)).toBeNull());
  it("only while we wait for one", () => expect(leadingYes("haan bhej do", initialState(ndr), MON)).toBeNull());
});
