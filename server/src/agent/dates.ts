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

/** When the evening slot ends (IST hour); past it nothing is left today. */
const LAST_SLOT_END_HOUR = 21;

/** Days we can offer: today to today+3, never a Sunday, and not today once its last slot has ended. */
export function validDates(now: Date = new Date()): string[] {
  const t = istNow(now);
  const from = t.hour >= LAST_SLOT_END_HOUR ? 1 : 0;
  return [0, 1, 2, 3].filter((n) => n >= from).map((n) => addDays(t.ymd, n)).filter((d) => dowOf(d) !== 0);
}

const OFFSET_PHRASES = ([
  // three days out ("narso"), then day after tomorrow, both before "tomorrow"
  ["narso", 3], ["narson", 3], ["narsho", 3], ["नरसों", 3], ["नरसो", 3],
  ["day after tomorrow", 2], ["day after tmrw", 2], ["overmorrow", 2], ["parso", 2], ["parson", 2], ["parsho", 2], ["परसों", 2], ["परसो", 2],
  ["நாளை மறுநாள்", 2], ["நாளைமறுநாள்", 2], ["naalai marunaal", 2], ["nalai maru naal", 2], ["naalai maru naal", 2], ["marunaal", 2], ["மறுநாள்", 2],
  // tomorrow
  ["tomorrow", 1], ["tommorow", 1], ["tomorow", 1], ["tmrw", 1], ["tmr", 1], ["tmrrw", 1], ["2moro", 1], ["2mrw", 1], ["kal", 1], ["kl", 1], ["कल", 1],
  ["நாளை", 1], ["நாளைக்கு", 1], ["naalai", 1], ["nalai", 1], ["naalaikku", 1], ["naalaiku", 1], ["nalaiku", 1], ["nalaikku", 1], ["naalaiki", 1], ["nalaiki", 1], ["naalaikki", 1], ["nalaikki", 1], ["naalaikku", 1],
  // today
  ["today", 0], ["aaj", 0], ["aj", 0], ["आज", 0], ["இன்று", 0], ["இன்னைக்கு", 0], ["indru", 0], ["inniku", 0], ["innaiku", 0], ["innikku", 0], ["innaikku", 0], ["ineki", 0], ["inaiku", 0],
] as [string, number][]).sort((a, b) => b[0].length - a[0].length);

const WEEKDAYS: [string[], number][] = [
  // short forms too ("wed", "thurs"), but never "sun": in Hinglish "sun lo" means "listen"
  [["sunday", "ravivar", "raviwar", "itwar", "itvar", "aitwar", "रविवार", "इतवार", "ஞாயிறு", "ஞாயிற்று", "gnayiru", "nayiru", "nyayiru", "gnayitru", "nayitru"], 0],
  [["monday", "mon", "somvar", "somwar", "सोमवार", "திங்கள்", "திங்கட்", "thingal", "thinkal", "thinga", "thingat"], 1],
  [["tuesday", "tue", "tues", "mangalvar", "mangalwar", "मंगलवार", "செவ்வாய்", "sevvai", "sevvaai"], 2],
  [["wednesday", "wed", "weds", "wednes", "budhvar", "budhwar", "बुधवार", "புதன்", "budhan", "pudhan"], 3],
  [["thursday", "thu", "thur", "thurs", "guruvar", "guruwar", "brihaspativar", "vrihaspativar", "veervar", "गुरुवार", "बृहस्पतिवार", "वीरवार", "வியாழன்", "வியாழ", "viyazhan", "vyazhan", "viyazha", "viyalan", "viyala"], 4],
  [["friday", "fri", "shukravar", "shukrawar", "शुक्रवार", "வெள்ளி", "velli"], 5],
  [["saturday", "sat", "shanivar", "shaniwar", "shanivaar", "शनिवार", "சனி", "sani"], 6],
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

/** Lower case, ASCII digits, and the Tamil "-day" suffix in Latin letters dropped ("budhan kizhamai", "viyazhakizhamai"). */
const dayText = (raw: string) => normalizeDigits(raw.normalize("NFC").toLowerCase()).replace(/(?<=[a-z])\s*(?:k|g)?(?:k|g)izh?amai\b/g, " ");

export type DayResult =
  | { ok: true; date: string; offset: number }
  | { ok: false; reason: "none" | "sunday" | "out_of_window" | "past"; date?: string };

/** Which calendar day did the customer mean? The last non-negated mention wins ("aaj nahi, kal"). */
export function parseDay(raw: string, now: Date = new Date()): DayResult {
  const text = dayText(raw);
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
  // "22/12" or "22-12", but not a time range ("2-3 pm") or a house number ("8-2-293", "B-17/2")
  for (const m of text.matchAll(/(?<![\d/\w-])(\d{1,2})[/-](\d{1,2})(?![\d/-])(?!\s*(?:am|pm|a\.m|p\.m|baje|bje|मणि|बजे|மணி|o'?clock|hrs?\b))/g)) {
    const before = text.slice(Math.max(0, m.index! - 12), m.index!);
    if (/(?:no|h\.?\s?no|house|flat|plot|#|between|bw|b\/w|from)\W*$/.test(before)) continue;
    if (Number(m[2]) < 1 || Number(m[2]) > 12) continue;
    candidates.push({ pos: m.index!, date: dateFor(today.ymd, Number(m[2]), Number(m[1])) });
  }
  // "24th", "24 tarikh", "24 तारीख", "24ஆம் தேதி", "on the 24": a day of this month (or next, once it has passed)
  for (const m of text.matchAll(/(?<![\d/\w-])(\d{1,2})(?:\s*(?:st|nd|rd|th)\b|\s*(?:tarikh|tareekh|tarik|tareek|tarikh|date|तारीख|तारीख़|ஆம்\s*தேதி|ம்\s*தேதி|தேதி|aam\s*thethi|thethi|tethi)|(?=\s*(?:ko\b|को)))/g)) {
    const day = Number(m[1]);
    if (day < 1 || day > 31) continue;
    if (candidates.some((c) => Math.abs(c.pos - m.index!) < 3)) continue;
    const t = new Date(`${today.ymd}T00:00:00Z`);
    let y = t.getUTCFullYear();
    let mo = t.getUTCMonth() + 1;
    if (day < t.getUTCDate() - 1) { mo += 1; if (mo > 12) { mo = 1; y += 1; } }
    candidates.push({ pos: m.index!, date: `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}` });
  }

  const pick = candidates.sort((a, b) => b.pos - a.pos)[0];
  if (!pick) return { ok: false, reason: "none" };
  return classify(pick.date, today.ymd);
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** One-word day names in Latin letters, the ones a misspelling can be matched against, with what each means. */
const DAY_WORDS = new Map<string, string>(
  [...OFFSET_PHRASES.map(([p, n]) => [p, `+${n}`] as const), ...WEEKDAYS.flatMap(([names, dow]) => names.map((w) => [w, `dow${dow}`] as const))]
    .filter(([w]) => /^[a-z]{4,}$/.test(w)),
);

/**
 * For a phrase the model has already marked as being about the day, and that the customer really wrote:
 * read it as parseDay does, and failing that, forgive one typo ("nalaikki", "wednsday", "parsoo"). Never used on
 * the whole message, where "mall" or "sale" would otherwise turn into days.
 */
export function parseDayPhrase(phrase: string, now: Date = new Date()): DayResult {
  const exact = parseDay(phrase, now);
  if (exact.ok || exact.reason !== "none") return exact;
  const base = dayText(phrase);
  const fixed = base.replace(/[a-z]{4,}/g, (tok) => {
    let best: string | null = null;
    let bestD = Infinity;
    let tie = false; // two equally close words that mean different days: leave it alone
    for (const [w, meaning] of DAY_WORDS) {
      const dist = editDistance(tok, w);
      if (dist < bestD) { best = w; bestD = dist; tie = false; } else if (dist === bestD && meaning !== DAY_WORDS.get(best!)) tie = true;
    }
    const allowed = tok.length >= 7 ? 2 : 1;
    return best && bestD <= allowed && !tie ? best : tok;
  });
  return fixed === base ? exact : parseDay(fixed, now);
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
  ["morning", "morning"], ["mrng", "morning"], ["morng", "morning"], ["subah", "morning"], ["subha", "morning"], ["subeh", "morning"], ["savere", "morning"], ["सुबह", "morning"], ["सवेरे", "morning"],
  ["காலை", "morning"], ["காலையில்", "morning"], ["kaalai", "morning"], ["kalai", "morning"], ["kaalaila", "morning"], ["kalaila", "morning"], ["kaalaiyila", "morning"],
  ["afternoon", "afternoon"], ["aftrnoon", "afternoon"], ["noon", "afternoon"], ["dopahar", "afternoon"], ["dophar", "afternoon"], ["dupahar", "afternoon"], ["dopehar", "afternoon"], ["दोपहर", "afternoon"],
  ["மதியம்", "afternoon"], ["மத்தியானம்", "afternoon"], ["madhiyam", "afternoon"], ["mathiyam", "afternoon"], ["mathiyanam", "afternoon"], ["madhiyanam", "afternoon"],
  ["evening", "evening"], ["evng", "evening"], ["evning", "evening"], ["shaam", "evening"], ["sham", "evening"], ["shm", "evening"], ["शाम", "evening"],
  ["மாலை", "evening"], ["சாயங்காலம்", "evening"], ["சாயந்திரம்", "evening"], ["maalai", "evening"], ["malai", "evening"], ["saayangalam", "evening"], ["sayangalam", "evening"], ["saayankalam", "evening"], ["saayandhiram", "evening"], ["sayanthiram", "evening"],
  ["night", "evening"], ["raat", "evening"], ["रात", "evening"], ["இரவு", "evening"], ["iravu", "evening"],
];

const slotOfHour = (h: number): Slot => (h < 12 ? "morning" : h < 17 ? "afternoon" : "evening");

/**
 * Every time of day the customer asks for, in order, leaving out the ones they rule out ("subah nahi", "காலை வேண்டாம்").
 * Two different ones ("make it afternoon, morning I have a meeting") are for the caller to settle.
 */
export function slotMentions(raw: string): Slot[] {
  const text = normalizeDigits(raw.normalize("NFC").toLowerCase());
  const wordSlot = new Map(SLOT_WORDS);
  const out: Slot[] = [];
  for (const f of findPhrases(text, SLOT_WORDS.map(([w]) => w))) {
    if (NEGATION.test(text.slice(f.end, f.end + 14))) continue;
    const s = wordSlot.get(f.phrase)!;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** Morning / afternoon / evening from a word ("shaam") or a clock time ("10 baje", "4 pm"). */
export function parseSlot(raw: string): Slot | null {
  const text = normalizeDigits(raw.normalize("NFC").toLowerCase());
  const words = findPhrases(text, SLOT_WORDS.map(([w]) => w));
  const wordSlot = new Map(SLOT_WORDS);
  const kept = words.filter((f) => !NEGATION.test(text.slice(f.end, f.end + 14)));
  if (kept.length) return wordSlot.get(kept[kept.length - 1]!.phrase)!;
  if (words.length) return null;

  const t = /(?<![\d:])(\d{1,2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)/.exec(text);
  if (t) {
    let h = Number(t[1]) % 12;
    if (t[2]!.startsWith("p")) h += 12;
    return slotOfHour(h);
  }
  const b = /(?<![\d:])(\d{1,2})(?::\d{2})?\s*(?:baje|bje|மணி|बजे|o'?clock|oclock|mani)/.exec(text);
  if (b) {
    const h = Number(b[1]);
    if (h >= 6 && h <= 11) return "morning";
    if (h === 12 || (h >= 1 && h <= 4)) return "afternoon";
    if (h >= 5 && h <= 8) return "evening";
  }
  return null;
}

const SLOT_END_HOUR: Record<Slot, number> = { morning: 12, afternoon: 17, evening: LAST_SLOT_END_HOUR };

/** Has this slot already ended today? */
export function slotHasPassed(date: string, slot: Slot, now: Date = new Date()): boolean {
  const t = istNow(now);
  return date === t.ymd && t.hour >= SLOT_END_HOUR[slot];
}
