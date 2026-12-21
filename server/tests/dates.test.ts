import { describe, expect, it } from "vitest";
import { classify, parseDay, parseSlot, slotHasPassed, validDates } from "../src/agent/dates.js";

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
