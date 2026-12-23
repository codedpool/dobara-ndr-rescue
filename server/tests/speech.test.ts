import { describe, expect, it } from "vitest";
import { dateLabel, datesList, LANGS, render, T, type TplKey } from "../src/agent/i18n.js";
import { promisesMoney } from "../src/agent/safety.js";
import { asksForLanguage, asksWho, isHello, looksInvented, looksLikeSpeech, normalizeHeard, sentences, toSpoken } from "../src/voice/speech.js";

const days = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];

describe("what we say aloud", () => {
  it("no template leaves links, STOP lines, yes/no brackets or unspoken shorthand in the speech", () => {
    for (const lang of LANGS) for (const key of Object.keys(T) as TplKey[]) {
      const written = render(key, lang, {
        name: "Kavya", brand: "Wakefit", dates: datesList(days, lang), date: dateLabel(days[1]!, lang), slot: "evening", line1: "Flat 302", landmark: "SBI ATM",
        pincode: "560038", missing: "pincode", link: "https://pay.example/A1", reprompt: "",
      });
      const spoken = toSpoken(written, lang);
      expect(spoken, `${key}/${lang}`).not.toMatch(/https?:|STOP|[()]|yes\/no|\d{6}|\b(Thu|Dec)\b/);
      expect(spoken.length, `${key}/${lang}`).toBeGreaterThan(5);
      expect(promisesMoney(spoken), `${key}/${lang}`).toBe(false);
    }
  });

  it("reads a choice of days without repeating the month, and a single day in full", () => {
    expect(toSpoken(`Which day? (${datesList(days, "en")})`, "en")).toBe("Which day? Wednesday 23, Thursday 24, Friday 25 or Saturday 26.");
    expect(toSpoken(render("confirm_reattempt", "en", { date: "Thu 24 Dec", slot: "evening" }), "en")).toBe("To confirm: we'll attempt delivery on Thursday 24 December, evening. Is that correct?");
  });

  it("spells out pincodes, in quotes for the engine that needs them", () => {
    expect(toSpoken("Pincode 560038.", "en")).toBe("Pincode 5 6 0 0 3 8.");
    expect(toSpoken("Pincode 560038.", "en", { quoteCodes: true })).toBe('Pincode "5 6 0 0 3 8".');
  });

  it("matches the grammar to a woman's voice, but only when she talks about herself", () => {
    expect(toSpoken(render("clarify", "hinglish", { reprompt: "" }), "hinglish")).toContain("samajh nahi payi");
    expect(toSpoken(render("clarify", "hi", { reprompt: "" }), "hi")).toContain("समझ नहीं पाई");
    expect(toSpoken(render("call_open", "hinglish", { name: "Kavya", brand: "Wakefit", reprompt: "" }), "hinglish")).toContain("deliver nahi ho paya");
  });

  it("splits into sentences so the first words can start early", () => {
    expect(sentences("Hello Kavya. We couldn't deliver your order. Which day suits you?")).toEqual(["Hello Kavya. We couldn't deliver your order.", "Which day suits you?"]);
    expect(sentences("ठीक है। कृपया पूरा पता और पिनकोड बताएँ।")).toHaveLength(1);
    expect(sentences("word ".repeat(100)).every((s) => s.length <= 240)).toBe(true);
  });
});

describe("what we hear", () => {
  it.each([
    ["5 6 0 0 3 8", "560038"],
    ["5-6-0-0-3-8.", "560038."],
    ["560 038", "560038"],
    ["56 00 38", "560038"],
    ["my pincode is five six double zero three eight okay", "my pincode is 560038 okay"],
    ["पांच छह शून्य शून्य तीन आठ", "560038"],
    ["ஐந்து ஆறு ஜீரோ ஜீரோ மூன்று எட்டு", "560038"],
  ])("joins a pincode read digit by digit: %s", (heard, want) => {
    expect(normalizeHeard(heard)).toBe(want);
  });

  it.each(["24, 25 ya 26", "24 25 26", "kal ek do baje", "flat 302, 12 A", "ek do teen"])("leaves other numbers alone: %s", (t) => {
    expect(normalizeHeard(t)).toBe(t);
  });

  it("knows a greeting and 'who is this?' in every language, and does not mistake an answer for one", () => {
    for (const t of ["Hello?", "Hello, hello.", "हेलो", "नमस्ते।", "வணக்கம்", "ஹலோ?", "Hi"]) expect(isHello(t), t).toBe(true);
    for (const t of ["Hello, tomorrow evening", "haan", "हाँ", "yes", "ஆமாம்", "", "..."]) expect(isHello(t), t).toBe(false);
    for (const t of ["Who is this?", "Sorry, who's calling?", "kaun bol raha hai", "कौन बोल रहा है?", "आप कौन हैं?", "யார் பேசுறீங்க?", "நீங்க யார்?"]) expect(asksWho(t), t).toBe(true);
    for (const t of ["tomorrow evening", "कल शाम को", "my brother who is at home will take it tomorrow evening"]) expect(asksWho(t), t).toBe(false);
  });

  it("notices a request for another language, not a mention in passing", () => {
    expect(asksForLanguage("English please")).toBe("en");
    expect(asksForLanguage("हिंदी में बोलिए")).toBe("hi");
    expect(asksForLanguage("தமிழில் பேசுங்க")).toBe("ta");
    expect(asksForLanguage("the guard at the gate of the English medium school will take it")).toBeNull();
  });

  it("drops silence, steady noise and the sentences models invent from them", () => {
    const tone = (f: (i: number) => number, sec = 1) => {
      const b = Buffer.alloc(16_000 * 2 * sec);
      for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(f(i)), i * 2);
      return b;
    };
    expect(looksLikeSpeech(tone(() => 0))).toBe(false);
    expect(looksLikeSpeech(tone((i) => 2000 * Math.sin(i / 5)))).toBe(false); // a steady hum
    expect(looksLikeSpeech(tone((i) => (Math.floor(i / 2400) % 2 ? 4000 : 40) * Math.sin(i / 8)))).toBe(true); // syllables
    expect(looksInvented("Thank you for watching!", "en")).toBe(true);
    expect(looksInvented(" . ", "en")).toBe(true);
    expect(looksInvented("kal subah", "hinglish")).toBe(false);
    expect(looksInvented("عمام سری", "ta")).toBe(true); // a script nobody on the call uses
    expect(looksInvented("कल शाम", "hinglish")).toBe(false);
  });
});

describe("answers to questions, spoken", () => {
  it("says an amount in rupees", () => {
    expect(toSpoken("The amount to pay on delivery is ₹1,499.", "en")).toBe("The amount to pay on delivery is 1499 rupees.");
    expect(toSpoken("டெலிவரியின் போது ₹499 செலுத்த வேண்டும்.", "ta")).toContain("499 ரூபாய்");
  });
  it("speaks about itself as the voice does", () => {
    expect(toSpoken(render("answer_who", "hinglish", { brand: "Wakefit" }), "hinglish")).not.toMatch(/raha hoon|sakta/);
    expect(toSpoken(render("answer_who", "hi", { brand: "Wakefit" }), "hi")).not.toMatch(/रहा हूँ|सकता/);
  });
});
