import { describe, expect, it } from "vitest";
import { classify, parseDay, parseDayPhrase, parseSlot, slotHasPassed, slotMentions, validDates } from "../src/agent/dates.js";

// Monday 21 Dec 2026, 10:00 IST
const MON = new Date("2026-12-21T04:30:00Z");
// Friday 25 Dec 2026, 10:00 IST (window reaches Sunday 27th)
const FRI = new Date("2026-12-25T04:30:00Z");

const day = (t: string, now = MON) => parseDay(t, now);

describe("parseDay", () => {
  it("resolves relative words in English, Hinglish, Hindi and Tamil", () => {
    expect(day("kal subah theek hai")).toEqual({ ok: true, date: "2026-12-22", offset: 1 });
    expect(day("tomorrow please")).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(day("parso aa jao")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("परसों सुबह")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("कल शाम को")).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(day("நாளை காலை வாங்க")).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(day("நாளை மறுநாள் வாங்க")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("naalai maru naal")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("aaj shaam")).toMatchObject({ ok: true, date: "2026-12-21", offset: 0 });
  });

  it("uses the last non-negated mention", () => {
    expect(day("aaj nahi, kal")).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(day("kal nahi parso")).toMatchObject({ ok: true, date: "2026-12-23" });
  });

  it("resolves weekday names", () => {
    expect(day("Tuesday evening")).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(day("budhvar ko")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("வியாழன் அன்று")).toMatchObject({ ok: true, date: "2026-12-24" });
  });

  it("rejects Sundays, even though they sit inside the window", () => {
    expect(day("Sunday", FRI)).toEqual({ ok: false, reason: "sunday", date: "2026-12-27" });
    expect(day("ravivar", FRI)).toMatchObject({ ok: false, reason: "sunday" });
    expect(day("kal", new Date("2026-12-26T04:30:00Z"))).toMatchObject({ ok: false, reason: "sunday" });
  });

  it("rejects dates beyond the 3 day window", () => {
    expect(day("27th December")).toMatchObject({ ok: false, reason: "out_of_window" });
    expect(day("Saturday")).toMatchObject({ ok: false, reason: "out_of_window" }); // 26 Dec is 5 days out
    expect(day("next Monday")).toMatchObject({ ok: false, reason: "out_of_window", date: "2026-12-28" });
    expect(day("agle somvar")).toMatchObject({ ok: false, reason: "out_of_window" });
  });

  it("parses explicit dates", () => {
    expect(day("22 dec please")).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(day("december 23rd")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("24/12")).toMatchObject({ ok: true, date: "2026-12-24" });
    expect(day("20 dec")).toMatchObject({ ok: false, reason: "past" });
  });

  it("does not read a clock time as a date", () => {
    expect(day("10 baje")).toEqual({ ok: false, reason: "none" });
    expect(day("hello")).toEqual({ ok: false, reason: "none" });
  });

  it("rolls the year over", () => {
    const dec30 = new Date("2026-12-30T04:30:00Z");
    expect(parseDay("2 jan", dec30)).toMatchObject({ ok: true, date: "2027-01-02" });
  });
});

describe("parseSlot", () => {
  it("reads words in all four languages", () => {
    expect(parseSlot("kal subah")).toBe("morning");
    expect(parseSlot("शाम को")).toBe("evening");
    expect(parseSlot("மதியம் வாங்க")).toBe("afternoon");
    expect(parseSlot("evening please")).toBe("evening");
    expect(parseSlot("dopahar mein")).toBe("afternoon");
    expect(parseSlot("காலை")).toBe("morning");
  });

  it("reads clock times", () => {
    expect(parseSlot("10 baje")).toBe("morning");
    expect(parseSlot("4 pm")).toBe("afternoon");
    expect(parseSlot("7pm")).toBe("evening");
    expect(parseSlot("9 am")).toBe("morning");
    expect(parseSlot("5 baje")).toBe("evening");
    expect(parseSlot("१० बजे")).toBe("morning");
  });

  it("returns null when there is no slot", () => {
    expect(parseSlot("parso")).toBeNull();
    expect(parseSlot("ok")).toBeNull();
  });
});

describe("window helpers", () => {
  it("lists valid dates without Sundays", () => {
    expect(validDates(MON)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
    expect(validDates(FRI)).toEqual(["2026-12-25", "2026-12-26", "2026-12-28"]);
  });

  it("detects a slot that has already ended today", () => {
    const evening = new Date("2026-12-21T15:00:00Z"); // 20:30 IST
    expect(slotHasPassed("2026-12-21", "morning", evening)).toBe(true);
    expect(slotHasPassed("2026-12-21", "evening", evening)).toBe(false);
    expect(slotHasPassed("2026-12-22", "morning", evening)).toBe(false);
  });

  it("classify handles garbage", () => {
    expect(classify("not-a-date", "2026-12-21")).toEqual({ ok: false, reason: "none" });
  });
});

// spellings and forms from the held-out conversations, none of which the 300 samples use
describe("how customers actually write days and times", () => {
  it("reads narso, short forms, Tamil in Latin letters and full Tamil weekday names", () => {
    const cases: [string, string][] = [
      ["narso shaam", "2026-12-24"], ["नरसों शाम को", "2026-12-24"], ["kl shm", "2026-12-22"],
      ["naalaiku saayangalam vaanga", "2026-12-22"], ["nalaiki kalaila 9 maniku", "2026-12-22"],
      ["வியாழக்கிழமை மதியம் 2 மணிக்கு", "2026-12-24"], ["திங்கட்கிழமை", "2026-12-21"], ["budhan kizhamai saayangalam", "2026-12-23"],
      ["viyazhakizhamai kaalaila", "2026-12-24"], ["can u come on wed", "2026-12-23"], ["thurs evng", "2026-12-24"],
    ];
    for (const [t, d] of cases) expect(day(t), t).toMatchObject({ ok: true, date: d });
  });

  it("reads a day of the month on its own", () => {
    expect(day("24th evening")).toMatchObject({ ok: true, date: "2026-12-24" });
    expect(day("23 tarikh ko shaam 6 ke baad")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("24 तारीख को")).toMatchObject({ ok: true, date: "2026-12-24" });
    expect(day("28th morning")).toMatchObject({ ok: false, reason: "out_of_window" });
  });

  it("does not read time ranges or house numbers as dates", () => {
    expect(day("Can u deliver bw 2-3 pm on wed")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(day("H.No 8-2-293, Road no 4, Banjara Hills, 500034")).toEqual({ ok: false, reason: "none" });
    expect(day("B-17/2 Sector 4 near park")).toEqual({ ok: false, reason: "none" });
    expect(day("sun lo bhai, kal shaam")).toMatchObject({ ok: true, date: "2026-12-22" });
  });

  it("forgives one typo, but only in words already marked as the day", () => {
    expect(parseDayPhrase("naalaikuu", MON)).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(parseDayPhrase("wednsday", MON)).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(parseDayPhrase("best", MON)).toEqual({ ok: false, reason: "none" });
    expect(parseDayPhrase("Vyazhakizhamai madhiyam", MON)).toMatchObject({ ok: true, date: "2026-12-24" });
    expect(day("wednsday")).toEqual({ ok: false, reason: "none" });
  });

  it("drops a time the customer rules out and reports two different ones", () => {
    expect(parseSlot("இல்ல, காலை வேண்டாம், சாயங்காலம் 6 மணிக்கு மேல வாங்க")).toBe("evening");
    expect(parseSlot("subah nahi, dopahar")).toBe("afternoon");
    expect(slotMentions("actually make it afternoon, morning i have a meeting")).toEqual(["afternoon", "morning"]);
    expect(slotMentions("kal shaam")).toEqual(["evening"]);
  });
});

describe("kal: tomorrow, or yesterday", () => {
  const MONDAY = new Date("2026-12-21T04:30:00Z");
  const at = (t: string) => parseDay(t, MONDAY);
  it("a past verb makes it yesterday, so it is no day to come on", () => {
    for (const t of ["kal koi nahi aaya tha, shaam ko aa jao", "kal koi nahi aaya tha shaam ko aa jao", "kal main ghar pe nahi tha", "kal delivery boy aaya hi nahi tha", "kal bhai aaya par main soya tha", "कल कोई नहीं आया था, शाम को आ जाओ", "कल मैं घर पर नहीं था"]) {
      expect(at(t), t).toEqual({ ok: false, reason: "none" });
    }
  });
  it("the day they do ask for still counts, and yesterday's time of day does not", () => {
    expect(at("kal koi nahi aaya tha, aaj bhej do")).toMatchObject({ ok: true, date: "2026-12-21" });
    expect(at("kal nahi tha ghar pe, kal bhej do")).toMatchObject({ ok: true, date: "2026-12-22" });
    expect(at("कल कोई नहीं आया था, परसों भेज दो")).toMatchObject({ ok: true, date: "2026-12-23" });
    expect(parseSlot("kal shaam ko koi nahi aaya tha, aaj bhej do")).toBeNull();
    expect(slotMentions("yesterday evening nobody came, send it tomorrow morning")).toEqual(["morning"]);
    expect(parseSlot("kal koi nahi aaya tha, shaam ko aa jao")).toBe("evening");
  });
  it("tomorrow stays tomorrow", () => {
    for (const t of ["kal bhej do", "kal shaam ko aa jao, aaj ghar pe nahi tha", "kal bhej do aaj main ghar pe nahi tha", "kal the evening slot please", "aaj time nahi tha to kal subah", "maine bola tha kal aana", "kal aaya to le lunga", "कल भेज दो, आज घर पर नहीं था", "कल सुबह"]) {
      expect(at(t), t).toMatchObject({ ok: true, date: "2026-12-22" });
    }
  });
});

describe("a day named only to rule it out", () => {
  const MONDAY = new Date("2026-12-21T04:30:00Z");
  it("the other day is the one they want", () => {
    for (const t of ["Thursday evening please, tomorrow I am not at home", "come thursday, I'm not available tomorrow", "guruvar shaam ko, kal main ghar pe nahi hoon", "thursday theek hai kal busy hoon", "गुरुवार को आना, कल मैं घर पर नहीं हूँ", "tomorrow I can't, thursday works"]) {
      expect(parseDay(t, MONDAY), t).toMatchObject({ ok: true, date: "2026-12-24" });
    }
  });
  it("named alone, or with only part of it ruled out, the day still stands", () => {
    for (const t of ["kal main ghar pe nahi hoon, guard ko de do", "kal subah busy hoon, shaam ko aana", "aaj busy hoon, kal bhej do"]) {
      expect(parseDay(t, MONDAY), t).toMatchObject({ ok: true, date: "2026-12-22" });
    }
  });
});
