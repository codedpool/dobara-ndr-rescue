import type { Slot } from "../tms/types.js";
import { normalizeDigits } from "./pii.js";

/**
 * Deterministic date and slot parsing. The model only passes the customer's own words;
 * the calendar maths happens here, on an injectable IST clock.
 */
const IST_MS = 5.5 * 3600_000;
export const WINDOW_DAYS = 3;

export interface IstNow {
  ymd: string;
  dow: number; // 0 = Sunday
  hour: number;
}

export function istNow(now: Date = new Date()): IstNow {
  const d = new Date(now.getTime() + IST_MS);
  return { ymd: d.toISOString().slice(0, 10), dow: d.getUTCDay(), hour: d.getUTCHours() };
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dowOf(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}

/** Dates the TMS will accept: today to today+3, never a Sunday. */
export function validDates(now: Date = new Date()): string[] {
  const t = istNow(now).ymd;
  return [0, 1, 2, 3].map((n) => addDays(t, n)).filter((d) => dowOf(d) !== 0);
}

const OFFSET_PHRASES = ([
  // day after tomorrow (must be tried before "tomorrow")
  ["day after tomorrow", 2], ["day after tmrw", 2], ["overmorrow", 2], ["parso", 2], ["parson", 2], ["parsho", 2], ["परसों", 2], ["परसो", 2],
  ["நாளை மறுநாள்", 2], ["நாளைமறுநாள்", 2], ["naalai marunaal", 2], ["nalai maru naal", 2], ["naalai maru naal", 2], ["marunaal", 2], ["மறுநாள்", 2],
  // tomorrow
  ["tomorrow", 1], ["tommorow", 1], ["tmrw", 1], ["tmr", 1], ["kal", 1], ["कल", 1], ["நாளை", 1], ["நாளைக்கு", 1], ["naalai", 1], ["nalai", 1], ["naalaikku", 1],
  // today
  ["today", 0], ["aaj", 0], ["aj", 0], ["आज", 0], ["இன்று", 0], ["இன்னைக்கு", 0], ["indru", 0], ["inniku", 0], ["innaiku", 0],
] as [string, number][]).sort((a, b) => b[0].length - a[0].length);

const WEEKDAYS: [string[], number][] = [
  [["sunday", "ravivar", "raviwar", "itwar", "itvar", "aitwar", "रविवार", "इतवार", "ஞாயிறு", "gnayiru", "nayiru"], 0],
  [["monday", "somvar", "somwar", "सोमवार", "திங்கள்", "thingal", "thinkal"], 1],
  [["tuesday", "mangalvar", "mangalwar", "मंगलवार", "செவ்வாய்", "sevvai", "sevvaai"], 2],
  [["wednesday", "budhvar", "budhwar", "बुधवार", "புதன்", "budhan", "pudhan"], 3],
  [["thursday", "guruvar", "guruwar", "brihaspativar", "vrihaspativar", "veervar", "गुरुवार", "बृहस्पतिवार", "वीरवार", "வியாழன்", "viyazhan", "vyazhan"], 4],
  [["friday", "shukravar", "shukrawar", "शुक्रवार", "வெள்ளி", "velli"], 5],
  [["saturday", "shanivar", "shaniwar", "shanivaar", "शनिवार", "சனி", "sani"], 6],
];

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const NEGATION = /^\s*[,.;-]?\s*(nahi|nahin|nhi|nahee|no\b|not\b|mat\b|வேண்டாம்|வேணாம்|नहीं|नही)/i;

const isAscii = (s: string) => /^[\x00-\x7f]+$/.test(s);

/** Find phrase occurrences; ASCII phrases must sit on word boundaries. */
function findPhrases(text: string, phrases: string[]): { pos: number; end: number; phrase: string }[] {
  const found: { pos: number; end: number; phrase: string }[] = [];
  let work = text;
  for (const p of [...phrases].sort((a, b) => b.length - a.length)) {
    const re = isAscii(p) ? new RegExp(`(?<![a-z])${p.replace(/ /g, "\\s+")}(?![a-z])`, "gi") : new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
    for (const m of work.matchAll(re)) {
      found.push({ pos: m.index!, end: m.index! + m[0].length, phrase: p });
      work = work.slice(0, m.index!) + " ".repeat(m[0].length) + work.slice(m.index! + m[0].length);
    }
  }
  return found.sort((a, b) => a.pos - b.pos);
}

export type DayResult =
  | { ok: true; date: string; offset: number }
  | { ok: false; reason: "none" | "sunday" | "out_of_window" | "past"; date?: string };

/** Which calendar day did the customer mean? The last non-negated mention wins ("aaj nahi, kal"). */
export function parseDay(raw: string, now: Date = new Date()): DayResult {
  const text = normalizeDigits(raw.normalize("NFC").toLowerCase());
  const today = istNow(now);
  const candidates: { pos: number; date: string }[] = [];

  // relative words
  const offsetByPhrase = new Map(OFFSET_PHRASES);
  for (const f of findPhrases(text, [...offsetByPhrase.keys()])) {
    if (NEGATION.test(text.slice(f.end, f.end + 14))) continue;
    candidates.push({ pos: f.pos, date: addDays(today.ymd, offsetByPhrase.get(f.phrase)!) });
  }

  // weekday names resolve to the next occurrence inside (or just beyond) the window
  const weekdayByName = new Map<string, number>();
  for (const [names, dow] of WEEKDAYS) for (const n of names) weekdayByName.set(n, dow);
  for (const f of findPhrases(text, [...weekdayByName.keys()])) {
    if (NEGATION.test(text.slice(f.end, f.end + 14))) continue;
    const dow = weekdayByName.get(f.phrase)!;
    // "next monday" never means today, even when today is a Monday
    const next = /(?:next|agle|agla|अगले|अगला|அடுத்த)\s*$/.test(text.slice(Math.max(0, f.pos - 14), f.pos));
    let n = next ? 1 : 0;
    while (n < 8 && dowOf(addDays(today.ymd, n)) !== dow) n++;
    candidates.push({ pos: f.pos, date: addDays(today.ymd, n) });
  }

  // "22 dec", "22nd december", "dec 22"
  const monthRe = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
  for (const m of text.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${monthRe})\\b|\\b(${monthRe})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)`, "g"))) {
    const day = Number(m[1] ?? m[4]);
    const month = MONTHS[(m[2] ?? m[3])!]!;
    candidates.push({ pos: m.index!, date: dateFor(today.ymd, month, day) });
  }
  // "22/12" or "22-12"
  for (const m of text.matchAll(/(?<![\d/])(\d{1,2})[/-](\d{1,2})(?![\d/])/g)) {
    candidates.push({ pos: m.index!, date: dateFor(today.ymd, Number(m[2]), Number(m[1])) });
  }

  const pick = candidates.sort((a, b) => b.pos - a.pos)[0];
  if (!pick) return { ok: false, reason: "none" };
  return classify(pick.date, today.ymd);
}

function dateFor(todayYmd: string, month: number, day: number): string {
  const year = Number(todayYmd.slice(0, 4));
  const mk = (y: number) => `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const same = mk(year);
  return same >= addDays(todayYmd, -1) ? same : mk(year + 1);
}

export function classify(date: string, todayYmd: string): DayResult {
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { ok: false, reason: "none" };
  const last = addDays(todayYmd, WINDOW_DAYS);
  if (date < todayYmd) return { ok: false, reason: "past", date };
  if (date > last) return { ok: false, reason: "out_of_window", date };
  if (dowOf(date) === 0) return { ok: false, reason: "sunday", date };
  const offset = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayYmd}T00:00:00Z`)) / 86400_000);
  return { ok: true, date, offset };
}

const SLOT_WORDS: [string, Slot][] = [
  ["morning", "morning"], ["subah", "morning"], ["subha", "morning"], ["savere", "morning"], ["सुबह", "morning"], ["सवेरे", "morning"], ["காலை", "morning"], ["kaalai", "morning"], ["kalai", "morning"],
  ["afternoon", "afternoon"], ["dopahar", "afternoon"], ["dophar", "afternoon"], ["दोपहर", "afternoon"], ["மதியம்", "afternoon"], ["madhiyam", "afternoon"], ["mathiyam", "afternoon"],
  ["evening", "evening"], ["shaam", "evening"], ["sham", "evening"], ["शाम", "evening"], ["மாலை", "evening"], ["maalai", "evening"], ["malai", "evening"],
  ["night", "evening"], ["raat", "evening"], ["रात", "evening"], ["இரவு", "evening"], ["iravu", "evening"],
];

const slotOfHour = (h: number): Slot => (h < 12 ? "morning" : h < 17 ? "afternoon" : "evening");

/** Morning / afternoon / evening from a word ("shaam") or a clock time ("10 baje", "4 pm"). */
export function parseSlot(raw: string): Slot | null {
  const text = normalizeDigits(raw.normalize("NFC").toLowerCase());
  const words = findPhrases(text, SLOT_WORDS.map(([w]) => w));
  const wordSlot = new Map(SLOT_WORDS);
  if (words.length) return wordSlot.get(words[words.length - 1]!.phrase)!;

  const t = /(?<![\d:])(\d{1,2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)/.exec(text);
  if (t) {
    let h = Number(t[1]) % 12;
    if (t[2]!.startsWith("p")) h += 12;
    return slotOfHour(h);
  }
  const b = /(?<![\d:])(\d{1,2})(?::\d{2})?\s*(?:baje|bje|மணி|बजे|o'?clock|oclock)/.exec(text);
  if (b) {
    const h = Number(b[1]);
    if (h >= 6 && h <= 11) return "morning";
    if (h === 12 || (h >= 1 && h <= 4)) return "afternoon";
    if (h >= 5 && h <= 8) return "evening";
  }
  return null;
}

const SLOT_END_HOUR: Record<Slot, number> = { morning: 12, afternoon: 17, evening: 21 };

/** Has this slot already ended today? */
export function slotHasPassed(date: string, slot: Slot, now: Date = new Date()): boolean {
  const t = istNow(now);
  return date === t.ymd && t.hour >= SLOT_END_HOUR[slot];
}
