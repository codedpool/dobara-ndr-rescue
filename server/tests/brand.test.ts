import { describe, expect, it } from "vitest";
import { BrandBook, DEFAULT_POLICY, fitLang, policySchema, TONES, type BrandPolicy } from "../src/agent/brand.js";
import { buildOpener, callPrompt, initialState, reminderText, step, type NdrContext } from "../src/agent/dialogue.js";
import { LANGS, render, T, type Lang, type TplKey } from "../src/agent/i18n.js";
import { promisesMoney } from "../src/agent/safety.js";
import type { Ctx, Pending, Understanding, WriteRequest } from "../src/agent/types.js";
import { MemoryStore } from "../src/store/memory.js";
import { REASONS } from "../src/tms/types.js";
import { toSpoken } from "../src/voice/speech.js";

const MON = new Date("2026-12-21T04:30:00Z"); // Mon 21 Dec 2026, 10:00 IST
const ndr = (o: Partial<NdrContext> = {}): NdrContext => ({
  reason: "CUSTOMER_NOT_REACHABLE", remark: "", brand: "Plum", name: "Kavya Sharma", city: "Mumbai", line1: "108, Civil Lines", pincode: "400013", preferredLanguage: "en", ...o,
});
const u = (o: Partial<Understanding> = {}): Understanding => ({
  language: "en", script: "latin", intent: "info", datePhrase: null, slot: null, anyTime: false, line1: null, landmark: null, pincode: null, confidence: 0.9, ...o,
});
const policy = (o: object = {}): BrandPolicy => policySchema.parse(o);
function ctxFor(p?: BrandPolicy) {
  const writes: WriteRequest[] = [];
  const ctx: Ctx = { now: MON, policy: p, checkPincode: async () => ({ valid: true, serviceable: true }), execute: async (r) => { writes.push(r); return { ok: true }; } };
  return { ctx, writes };
}

/** How each option sounds in any of the four languages. */
const OFFERS = {
  prepaid: /pay online|online pay|prepaid|payment link|ऑनलाइन|प्रीपेड|पेमेंट लिंक|ஆன்லைன|ப்ரீபெய்ட்/i,
  rto: /\breturn\b|send it back|wapas|wapsi|वापस|वापसी|திருப்பி/i,
  address: /pincode|house|landmark|ghar|पिनकोड|मकान|लैंडमार्क|பின்கோட|அடையாள/i,
};

describe("an option the brand switched off is never offered", () => {
  for (const off of ["prepaid", "rto", "address"] as const) {
    it(`${off}: not in any opening, reminder, call or answer, in any language or tone`, async () => {
      for (const tone of TONES) for (const lang of LANGS) for (const reason of REASONS) for (const remark of ["", "says not ordered", "pincode wrong", "house number missing"]) {
        const p = policy({ tone, actions: { [off]: false } });
        const n = ndr({ reason, remark, preferredLanguage: lang });
        const s = { ...initialState(n), lang, langLocked: true };
        const { ctx, writes } = ctxFor(p);
        const said = [buildOpener(n, MON, p)];
        if (!(off === "address" && reason === "ADDRESS_ISSUE")) { // the desk takes those over at the opening
          said.push(reminderText(s, MON, p), callPrompt("call_open", s, MON, p));
          for (const intent of ["discount", "off_topic", "unclear"] as const) {
            const r = await step(s, u({ intent, language: "other", script: "other" }), "hmm", ctx);
            said.push(...r.replies);
          }
        }
        for (const t of said) {
          expect(t, `${off} ${tone} ${lang} ${reason} ${remark}`).not.toMatch(OFFERS[off]);
          expect(promisesMoney(t)).toBe(false);
        }
        expect(writes).toEqual([]);
      }
    });
  }

  it("asked for anyway, the agent passes it to a person and writes nothing", async () => {
    const all = policy({ actions: { prepaid: false, rto: false, address: false } });
    for (const [text, und] of [
      ["I'll pay online", u({ intent: "prepaid" })],
      ["send it back", u({ intent: "refuse" })],
      ["new address 14 MG Road, 560001", u({ line1: "14 MG Road", pincode: "560001" })],
    ] as const) {
      const { ctx, writes } = ctxFor(all);
      const r = await step(initialState(ndr()), und, text, ctx);
      expect(r.handoff?.reason).toMatch(/not allowed for this brand/);
      expect(r.state.stage).toBe("handed_off");
      expect(writes).toEqual([]);
    }
  });

  it("a yes to something the brand has just switched off is not carried out", async () => {
    for (const pending of [{ kind: "prepaid" }, { kind: "rto", reason: "x" }, { kind: "address", line1: "1 A", landmark: "b", pincode: "400001", city: "c" }] as Pending[]) {
      const { ctx, writes } = ctxFor(policy({ actions: { prepaid: false, rto: false, address: false } }));
      const r = await step({ ...initialState(ndr()), stage: "confirming", pending }, u({ intent: "yes" }), "yes", ctx);
      expect(writes).toEqual([]);
      expect(r.handoff).toBeDefined();
    }
  });

  it("STOP and new delivery slots work under the strictest rules", async () => {
    const strict = policy({ tone: "formal", languages: ["en"], actions: { prepaid: false, rto: false, address: false }, calls: false });
    const a = ctxFor(strict);
    await step(initialState(ndr()), u({ intent: "opt_out" }), "STOP", a.ctx);
    expect(a.writes).toEqual([{ action: "opt_out" }]);
    const b = ctxFor(strict);
    const r1 = await step(initialState(ndr()), u({ datePhrase: "tomorrow", slot: "evening" }), "tomorrow evening", b.ctx);
    await step(r1.state, u({ intent: "yes" }), "yes", b.ctx);
    expect(b.writes).toEqual([{ action: "reattempt", date: "2026-12-22", slot: "evening" }]);
  });
});

describe("holding bookings for approval", () => {
  const book = async (p: BrandPolicy, pending: Pending) => {
    const { ctx, writes } = ctxFor(p);
    return { r: await step({ ...initialState(ndr()), lang: "en", stage: "confirming", pending }, u({ intent: "yes" }), "yes", ctx), writes, ctx };
  };
  it("a yes goes to the desk and nothing is booked", async () => {
    const { r, writes } = await book(policy({ approval: true }), { kind: "reattempt", date: "2026-12-22", slot: "evening" });
    expect(writes).toEqual([]);
    expect(r.state).toMatchObject({ stage: "handed_off", held: true, pending: { date: "2026-12-22", slot: "evening" } });
    expect(r.handoff?.reason).toBe("booking waiting for approval");
    expect(r.replies[0]).toMatch(/asked our team to book Tue 22 Dec, evening/);
  });
  it("only new slots are held; off by default", async () => {
    expect((await book(policy({ approval: true }), { kind: "prepaid" })).writes).toEqual([{ action: "prepaid" }]);
    expect((await book(policy(), { kind: "reattempt", date: "2026-12-22", slot: "evening" })).writes).toHaveLength(1);
  });
  it("if the customer adds something, a person reads it before anything is approved", async () => {
    const { r, ctx } = await book(policy({ approval: true }), { kind: "reattempt", date: "2026-12-22", slot: "evening" });
    expect((await step(r.state, u({ intent: "yes" }), "yes", ctx)).state.held).toBe(true);
    const more = await step(r.state, u({ datePhrase: "Wednesday" }), "actually Wednesday", ctx);
    expect(more).toMatchObject({ replies: [], state: { held: false }, handoff: { reason: "the customer wrote again before the booking was approved" } });
  });
});

describe("a yes that comes too late", () => {
  const late = async (date: string, now: Date, extra: Partial<Ctx> = {}) => {
    const { ctx, writes } = ctxFor();
    const r = await step({ ...initialState(ndr()), lang: "en", stage: "confirming", pending: { kind: "reattempt", date, slot: "afternoon" } }, u({ intent: "yes" }), "yes", { ...ctx, now, ...extra });
    return { r, writes };
  };
  it("a slot that has gone by is not booked; the customer picks another", async () => {
    const evening = new Date("2026-12-21T14:30:00Z"); // 20:00 IST, the afternoon is over
    const today = await late("2026-12-21", evening);
    expect(today.writes).toEqual([]);
    expect(today.r.state).toMatchObject({ stage: "collecting", pending: null, slots: {} });
    expect(today.r.replies[0]).toMatch(/already passed today/);
    const gone = await late("2026-12-21", new Date("2026-12-22T04:30:00Z"));
    expect(gone.writes).toEqual([]);
    expect(gone.r.replies[0]).toMatch(/from today up to 3 days ahead/);
    expect((await late("2026-12-22", evening)).writes).toHaveLength(1);
  });
  it("a booking already sent before a crash is finished, whatever the time", async () => {
    expect((await late("2026-12-21", new Date("2026-12-21T14:30:00Z"), { underWay: () => true })).writes).toHaveLength(1);
  });
  it("the reminder does not ask about a slot that has gone by", () => {
    const s = { ...initialState(ndr()), lang: "en" as const, stage: "confirming" as const, pending: { kind: "reattempt" as const, date: "2026-12-21", slot: "morning" as const } };
    expect(reminderText(s, MON)).toMatch(/To confirm/);
    expect(reminderText(s, new Date("2026-12-21T08:30:00Z"))).toMatch(/already passed today/);
  });
});

describe("languages", () => {
  it("answers in the nearest language the brand allows", async () => {
    const p = policy({ languages: ["en", "hinglish"] });
    expect(fitLang("hi", p)).toBe("hinglish");
    expect(fitLang("ta", p)).toBe("en");
    const { ctx } = ctxFor(p);
    const r = await step(initialState(ndr({ preferredLanguage: "ta" })), u({ language: "ta", script: "tamil", datePhrase: "நாளை", slot: "evening" }), "நாளை மாலை", ctx);
    expect(r.state.lang).toBe("en");
    expect(r.replies[0]).toMatch(/^To confirm/);
  });

  it("opens only in allowed languages, once each", () => {
    expect(buildOpener(ndr({ preferredLanguage: null, city: "Chennai" }), MON, policy({ languages: ["en"] })).match(/STOP/g)).toHaveLength(1);
    expect(buildOpener(ndr({ preferredLanguage: "hi" }), MON, policy({ languages: ["ta"] }))).toMatch(/வணக்கம்/);
  });
});

describe("tone", () => {
  it("changes the manner and keeps the facts", () => {
    const facts = { name: "Kavya", brand: "Plum", date: "Tue 22 Dec", slot: "evening", line1: "14 MG Road", landmark: "SBI", pincode: "560001", dates: "Tue 22 Dec", reprompt: "When?" };
    for (const lang of LANGS) for (const [key, needs] of [["reattempt_done", ["date", "slot"]], ["address_done", ["line1", "landmark", "pincode"]], ["reminder", ["name", "brand", "reprompt"]], ["opener_not_reached", ["name", "brand", "dates"]]] as [TplKey, (keyof typeof facts)[]][]) {
      const said = TONES.map((tone) => render(key, lang, { ...facts, tone }));
      expect(new Set(said).size, `${key} ${lang}`).toBe(3);
      for (const t of said) {
        for (const k of needs) expect(t).toContain(facts[k]);
        expect(promisesMoney(t)).toBe(false);
      }
    }
  });

  it("the default rules change nothing: same words as with no rules at all", () => {
    for (const reason of REASONS) for (const lang of LANGS as Lang[]) {
      const n = ndr({ reason, preferredLanguage: lang });
      expect(buildOpener(n, MON, DEFAULT_POLICY)).toBe(buildOpener(n, MON));
    }
    expect(Object.keys(T).length).toBeGreaterThan(30);
  });

  it("emoji are written, never read out on a call", () => {
    expect(toSpoken(render("reattempt_done", "en", { tone: "warm", date: "Tue 22 Dec", slot: "evening" }), "en")).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("the brand book", () => {
  it("starts from defaults, lasts across a restart, ignores letter case, and shrugs off a bad row", async () => {
    const store = new MemoryStore();
    const a = await new BrandBook(store).load();
    expect(a.policyFor("Plum")).toEqual(DEFAULT_POLICY);
    await a.save("Plum", policy({ tone: "warm", actions: { rto: false } }), "Asha");
    await a.save("plum", policy({ tone: "formal" }), "Ravi");
    await store.saveBrand("Snitch", { tone: "shouting" }, "someone");
    const b = await new BrandBook(store).load();
    expect(b.policyFor("PLUM ").tone).toBe("formal");
    expect(b.policyFor("Snitch")).toEqual(DEFAULT_POLICY);
    expect((await b.list()).map((x) => [x.name, x.updatedBy])).toEqual([["Plum", "Ravi"], ["Snitch", "someone"]]);
  });

  it("refuses a brand with no language left", () => {
    expect(policySchema.safeParse({ languages: [] }).success).toBe(false);
  });
});
