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
  ["day after day after tomorrow", 3], ["narso", 3], ["narson", 3], ["narsho", 3], ["नरसों", 3], ["नरसो", 3],
  ["day after tomorrow", 2], ["day after tmrw", 2], ["overmorrow", 2], ["parso", 2], ["parson", 2], ["parsho", 2], ["परसों", 2], ["परसो", 2],
  ["நாளை மறுநாள்", 2], ["நாளைமறுநாள்", 2], ["naalai marunaal", 2], ["nalai maru naal", 2], ["naalai maru naal", 2], ["marunaal", 2], ["மறுநாள்", 2],
  // spoken Tamil: "naalannaikku"
  ["naalannaikku", 2], ["naalaanaikku", 2], ["naalannikku", 2], ["naalaannikku", 2], ["naalai kazhichu", 2], ["naala kazhichu", 2],
  ["நாளான்னைக்கு", 2], ["நாளன்னைக்கு", 2], ["நாளான்னிக்கு", 2], ["நாளன்னிக்கு", 2], ["நாளானைக்கு", 2], ["நாளைன்னைக்கு", 2], ["நாளை கழிச்சு", 2], ["நாளைக்கு அடுத்த நாள்", 2],
  // tomorrow
  ["tomorrow", 1], ["tommorow", 1], ["tomorow", 1], ["tmrw", 1], ["tmr", 1], ["tmrrw", 1], ["tom", 1], ["2moro", 1], ["2mrw", 1], ["kal", 1], ["kl", 1], ["कल", 1],
  ["நாளை", 1], ["நாளைக்கு", 1], ["நாளிக்கு", 1], ["naalai", 1], ["nalai", 1], ["naalaikku", 1], ["naalaiku", 1], ["nalaiku", 1], ["nalaikku", 1], ["naalaiki", 1], ["nalaiki", 1], ["naalaikki", 1], ["nalaikki", 1], ["naalaikku", 1],
  // today
  ["tonight", 0], ["tonite", 0], ["2nite", 0], ["2day", 0], ["today", 0], ["aaj", 0], ["aj", 0], ["आज", 0], ["இன்று", 0], ["இன்னைக்கு", 0], ["இன்னிக்கு", 0], ["indru", 0], ["inniku", 0], ["innaiku", 0], ["innikku", 0], ["innaikku", 0], ["ineki", 0], ["inaiku", 0],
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

const NEGATION = /^\s*[,.;-]?\s*(nahi|nahin|nhi|nahee|no\b|not\b|mat\b|vendam|vendaam|venam|venaam|வேண்டாம்|வேணாம்|வேண்டா|नहीं|नही)/i;

/**
 * Weekdays said without their ending: "budh ko", "गुरु को सुबह", "jumma ke din". On their own these are also names and
 * everyday words (guru, mangal, som), so they need what follows a day: "ko", "ke din", a time of day.
 */
const SHORT_WEEKDAYS: [string, number][] = [
  ["som", 1], ["mangal", 2], ["budh", 3], ["guru(?!\\s+hai)", 4], ["brihaspat", 4], ["shukra?", 5], ["jumm?a", 5], ["jumme", 5], ["shani", 6],
  ["सोम", 1], ["मंगल", 2], ["बुध", 3], ["गुरु", 4], ["गुरू", 4], ["शुक्र", 5], ["जुम्मा", 5], ["जुम्मे", 5], ["जुमा", 5], ["शनि", 6],
];
const AFTER_DAY = "(?:ko|ke\\s+(?:din|roz)|ki\\s+(?:subah|shaam|sham|dopahar)|tak|subah|shaam|sham|dopahar|hai|को|के\\s*दिन|की\\s*(?:सुबह|शाम|दोपहर)|तक|सुबह|शाम|दोपहर|है)";
/** "budh" and "बुध" are hardly ever anything else, so a verb is enough after them: "budh kar do", "बुध रख लो". */
const AFTER_CLEAR_DAY = "(?:kar\\S*|rakh\\S*|aur|ya|theek|thik|chaleg\\S*|bhej\\S*|aa|aana|कर\\S*|रख\\S*|और|या|ठीक|चलेग\\S*|भेज\\S*|आ|आना)";

/** Days people name by the festival. "before Christmas" is a deadline, not a day, and is left alone. */
const FESTIVALS: [RegExp, number, number][] = [
  [/(?:christmas|x-?mas)\s*eve/g, 12, 24], [/(?:christmas|x-?mas|क्रिसमस|கிறிஸ்துமஸ்)(?!\s*eve)/g, 12, 25],
  [/(?:naye|nay?a)\s*saal\s*(?:ke\s*(?:pehle\s*)?din|ko)|नए\s*साल\s*(?:के\s*(?:पहले\s*)?दिन|को)|புத்தாண்டு/g, 1, 1],
  [/new\s*year'?s?\s*eve/g, 12, 31], [/new\s*year(?!'?s?\s*eve)/g, 1, 1],
];

/** "2nd floor", "27th Main", "4th Cross Street" are places, not dates. */
const ORDINAL_PLACE = /^\s*(?:[a-z]\s+)?(?:floor|flr|main|cross|street|st\b|road|rd\b|avenue|ave\b|lane|stage|phase|block|sector|mile|gate|building|bldg|house|flat|attempt|time|order)/;

/** Spelling varies most in romanised Tamil and Hindi: doubled letters, th/dh/d/t, zh/l, v/w. Two spellings that fold alike are one word. */
const fold = (w: string) => w.replace(/zh/g, "l").replace(/[dt]h?/g, "t").replace(/w/g, "v").replace(/(.)\1+/g, "$1");
function foldTable(words: [string, unknown][]): Map<string, string> {
  const out = new Map<string, string>();
  const meaning = new Map<string, unknown>();
  for (const [w, m] of words) {
    if (!/^[a-z]{5,}$/.test(w)) continue;
    const f = fold(w);
    if (meaning.has(f) && meaning.get(f) !== m) out.delete(f);
    else if (!meaning.has(f)) out.set(f, w);
    meaning.set(f, m);
  }
  return out;
}
/** Rewrites a known word in an unlisted spelling to the listed one, and touches nothing else. */
const respell = (text: string, table: Map<string, string>) => text.replace(/[a-z]{5,}/g, (w) => table.get(fold(w)) ?? w);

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

/**
 * "kal" is both tomorrow and yesterday; the verb tells which. "kal koi nahi aaya tha, shaam ko aa jao" is about
 * yesterday, so that clause says nothing about when to come, and neither does its time of day. A clause ends at
 * punctuation, another day, a joining word, or a verb that asks for something ("kal bhej do").
 */
const CLAUSE_END = "[,.;!?\\n।]|(?<![\\p{L}\\p{M}])(?:kal|aaj|parso|aur|lekin|magar|isliye|agar|to|toh|but|and|so|(?:aa|bhej|kar|de|le)\\s*(?:do|dena|dijiye|jao|jana|lo|lena)|bhejo|bhejna|karo|karna|aao|aana|aaiye|\\p{L}+(?:ega|egi|enge|unga|ungi)|कल|आज|परसों|और|लेकिन|मगर|इसलिए|अगर|तो|भेज\\S*|कर\\s*(?:दो|देना|दीजिए)|आ\\s*(?:जाओ|जाना|जाइए)|आना|आइए)(?![\\p{L}\\p{M}])";
const PAST_VERB = "(?<![\\p{L}\\p{M}])(?:tha|thi|(?:nahi|nahin|nhi|pe|par|aaye|aye|gaye|bole|mile)\\s+the|(?:aaya|aya|aayi|ayi|mila|mili|uthaya)(?!\\s+(?:to|toh|hai)(?![a-z]))|था|थी|थे|(?:आया|आई|आयी|मिला|उठाया)(?!\\s+(?:तो|है)))(?![\\p{L}\\p{M}])";
const DAY_SAID = /(?<![\p{L}\p{M}])(?:kal|aaj|कल|आज)(?![\p{L}\p{M}])/giu;
const YESTERDAY = /(?<![\p{L}\p{M}])(?:yesterday(?:\s+(?:morning|afternoon|evening|night))?|last\s+night)(?![\p{L}\p{M}])/giu;

/** The message without what it says about yesterday, or about earlier today ("aaj ghar pe nahi tha"). Blanked, not cut, so positions stay the same. */
export function withoutYesterday(raw: string): string {
  let text = raw.normalize("NFC").replace(YESTERDAY, (m) => " ".repeat(m.length));
  for (const m of [...text.matchAll(DAY_SAID)]) {
    const rest = text.slice(m.index + m[0].length);
    const past = new RegExp(PAST_VERB, "iu").exec(rest);
    const end = new RegExp(CLAUSE_END, "iu").exec(rest);
    if (!past || (end && end.index < past.index)) continue;
    const upTo = m.index + m[0].length + past.index + past[0].length;
    text = text.slice(0, m.index) + " ".repeat(upTo - m.index) + text.slice(upTo);
  }
  return text;
}

/** Lower case, ASCII digits, and the Tamil "-day" suffix in Latin letters dropped ("budhan kizhamai", "viyazhakizhamai"). */
const dayText = (raw: string) => normalizeDigits(withoutYesterday(raw).toLowerCase()).replace(/(?<=[a-z])\s*(?:k|g)?(?:k|g)izh?amai\b/g, " ");

export type DayResult =
  | { ok: true; date: string; offset: number }
  | { ok: false; reason: "none" | "sunday" | "out_of_window" | "past"; date?: string };

const AWAY = "(?<![\\p{L}\\p{M}])(?:not\\s+(?:be\\s+)?(?:at\\s+home|home|available|there|here|in\\s+town|possible|free|going\\s+to\\s+be)|won'?t\\s+be|can'?t|cannot|busy|out\\s+of\\s+(?:town|station)|travell?ing|(?:ghar\\s+)?(?:pe|par)\\s+(?:nahi|nahin|nhi)|(?:nahi|nahin|nhi)\\s+(?:rah\\S+|hoon|hu|hun|mil\\S+)|bahar\\s+(?:hoon|hu|hun|rah\\S+)|घर\\s+पर\\s+नहीं|नहीं\\s+(?:रह\\S+|हूँ|हूं|मिल\\S+))(?![\\p{L}\\p{M}])";
/**
 * "Thursday evening please, tomorrow I am not at home": a day named only to rule it out. Used when the message names
 * another day too: "kal ghar pe nahi hoon, guard ko de do" is still about tomorrow, and so is "kal subah busy hoon,
 * shaam ko aana", which rules out a time and not the day.
 */
function awayOn(text: string, pos: number): boolean {
  if (new RegExp(`${AWAY}\\s+(?:on\\s+)?$`, "iu").test(text.slice(0, pos))) return true;
  const rest = text.slice(pos).replace(/^[^\s,.;]+/, "");
  const away = new RegExp(AWAY, "iu").exec(rest);
  const end = new RegExp(CLAUSE_END, "iu").exec(rest);
  return away !== null && !(end && end.index < away.index) && !findPhrases(rest.slice(0, away.index), SLOT_WORDS.map(([w]) => w)).length;
}

/** Which calendar day did the customer mean? The last non-negated mention wins ("aaj nahi, kal"). */
export function parseDay(raw: string, now: Date = new Date()): DayResult {
  const text = respell(dayText(raw), DAY_SPELLINGS);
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

  for (const [name, dow] of SHORT_WEEKDAYS) {
    const after = name === "budh" || name === "बुध" ? `(?:${AFTER_DAY}|${AFTER_CLEAR_DAY})` : AFTER_DAY;
    const re = new RegExp(`(?<![\\p{L}\\p{M}])${name}\\s+(?=${after}(?![\\p{L}\\p{M}]))`, "gu");
    for (const m of text.matchAll(re)) {
      if (NEGATION.test(text.slice(m.index! + m[0].length).replace(/^(?:ko|को)/, ""))) continue;
      let n = 0;
      while (n < 8 && dowOf(addDays(today.ymd, n)) !== dow) n++;
      candidates.push({ pos: m.index!, date: addDays(today.ymd, n) });
    }
  }
  for (const [re, month, day] of FESTIVALS) {
    for (const m of text.matchAll(re)) {
      if (/(?:before|by|after|until|till|happy|merry)\s+(?:the\s+)?$/.test(text.slice(0, m.index!)) || /^\s*(?:se pehle|ke baad|ke pehle|gift|sale)/.test(text.slice(m.index! + m[0].length))) continue;
      candidates.push({ pos: m.index!, date: dateFor(today.ymd, month, day) });
    }
  }

  // "22 dec", "22nd december", "dec 22"
  const monthRe = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
  for (const m of text.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${monthRe})\\b|\\b(${monthRe})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)`, "g"))) {
    const day = Number(m[1] ?? m[4]);
    const month = MONTHS[(m[2] ?? m[3])!]!;
    candidates.push({ pos: m.index!, date: dateFor(today.ymd, month, day) });
  }
  // "22/12" or "22-12", but not a time range ("2-3 pm") or a house number ("8-2-293", "B-17/2")
  for (const m of text.matchAll(/(?<![\d/\w-])(\d{1,2})([/-])(\d{1,2})(?![\d/-])(?!\s*(?:am|pm|a\.m|p\.m|baje|bje|मणि|बजे|மணி|o'?clock|hrs?\b))/g)) {
    const before = text.slice(Math.max(0, m.index! - 12), m.index!);
    if (/(?:no|h\.?\s?no|house|flat|plot|#|between|bw|b\/w|from)\W*$/.test(before)) continue;
    if (Number(m[3]) < 1 || Number(m[3]) > 12) continue;
    // "6-7 in the evening", "5-6 tak": nobody asks for a delivery half a year from now
    const date = dateFor(today.ymd, Number(m[3]), Number(m[1]));
    if (date > addDays(today.ymd, m[2] === "-" ? 7 : 45)) continue;
    candidates.push({ pos: m.index!, date });
  }
  // "24th", "24 tarikh", "24 तारीख", "24ஆம் தேதி", "on the 24": a day of this month (or next, once it has passed)
  for (const m of text.matchAll(/(?<![\d/\w-])(\d{1,2})(?:\s*(?:st|nd|rd|th)\b|\s*(?:tarikh|tareekh|tarik|tareek|tarikh|date|तारीख|तारीख़|ஆம்\s*தேதி|ம்\s*தேதி|தேதி|aam\s*thethi|thethi|tethi)|(?=\s*(?:ko\b|को)))/g)) {
    const day = Number(m[1]);
    if (day < 1 || day > 31) continue;
    if (candidates.some((c) => Math.abs(c.pos - m.index!) < 3)) continue;
    if (ORDINAL_PLACE.test(text.slice(m.index! + m[0].length))) continue;
    const t = new Date(`${today.ymd}T00:00:00Z`);
    let y = t.getUTCFullYear();
    let mo = t.getUTCMonth() + 1;
    if (day < t.getUTCDate() - 1) { mo += 1; if (mo > 12) { mo = 1; y += 1; } }
    candidates.push({ pos: m.index!, date: `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}` });
  }

  const free = candidates.filter((c) => !awayOn(text, c.pos));
  const pick = (free.length ? free : candidates).sort((a, b) => b.pos - a.pos)[0];
  if (!pick) return { ok: false, reason: "none" };
  return classify(pick.date, today.ymd);
}

const DAY_SPELLINGS = foldTable([
  ...OFFSET_PHRASES.map(([p, n]) => [p, `+${n}`] as [string, string]),
  ...WEEKDAYS.flatMap(([names, dow]) => names.map((w) => [w, `dow${dow}`] as [string, string])),
]);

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
  ["saayandhram", "evening"], ["saayantram", "evening"], ["saayngaalam", "evening"], ["சாயந்தரம்", "evening"], ["சாய்ங்காலம்", "evening"],
  // times people name by what they do then
  ["before lunch", "morning"], ["lunch se pehle", "morning"], ["lunch ke pehle", "morning"], ["lunch", "afternoon"], ["लंच", "afternoon"],
  ["after office", "evening"], ["after work", "evening"], ["office ke baad", "evening"], ["ऑफिस के बाद", "evening"], ["ऑफ़िस के बाद", "evening"], ["office mudinju", "evening"], ["office mudichu", "evening"],
  ["tonight", "evening"], ["tonite", "evening"], ["2nite", "evening"], ["night", "evening"], ["raat", "evening"], ["रात", "evening"], ["இரவு", "evening"], ["iravu", "evening"],
];

const slotOfHour = (h: number): Slot => (h < 12 ? "morning" : h < 17 ? "afternoon" : "evening");
/** An hour with no am or pm. Nobody expects a courier at 6 or 7 in the morning, so those are the evening. */
const slotOfBareHour = (h: number): Slot | null => (h >= 8 && h <= 11 ? "morning" : h === 12 || (h >= 1 && h <= 4) ? "afternoon" : h >= 5 && h <= 7 ? "evening" : null);

const SLOT_SPELLINGS = foldTable(SLOT_WORDS);
const slotText = (raw: string) => respell(normalizeDigits(withoutYesterday(raw).toLowerCase()), SLOT_SPELLINGS);

/** A time that can be read two ways: a clock hour, or a time of day in a sentence that also rules something out. */
export function slotIsSoft(raw: string): boolean {
  const text = slotText(raw);
  return /(?<![\d:/-])\d{1,2}(?::\d{2})?\s*(?:baje|bje|மணி|बजे|o'?clock|mani|am|pm|ku\b)/.test(text) ||
    /(?<![\p{L}\p{M}])(nahi|nahin|nhi|not|no|vendam|vendaam|venam|venaam|illa|illai|வேண்டாம்|வேணாம்|இல்ல|இல்லை|नहीं|नही|मत)(?![\p{L}\p{M}])/u.test(text);
}

/**
 * Every time of day the customer asks for, in order, leaving out the ones they rule out ("subah nahi", "காலை வேண்டாம்").
 * Two different ones ("make it afternoon, morning I have a meeting") are for the caller to settle.
 */
export function slotMentions(raw: string): Slot[] {
  const text = slotText(raw);
  const wordSlot = new Map(SLOT_WORDS);
  const out: Slot[] = [];
  for (const f of findPhrases(text, SLOT_WORDS.map(([w]) => w))) {
    if (NEGATION.test(text.slice(f.end, f.end + 14))) continue;
    const s = wordSlot.get(f.phrase)!;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** Does a phrase the model marked as the day say anything besides a time ("evening", "7 baje")? */
export function namesADay(phrase: string): boolean {
  let text = slotText(phrase);
  for (const f of findPhrases(text, SLOT_WORDS.map(([w]) => w)).reverse()) text = text.slice(0, f.pos) + " " + text.slice(f.end);
  return /\p{L}{2,}/u.test(text.replace(/(?<![\p{L}\p{M}])(baje|bje|mani|am|pm|ko|me|mein|ke|ki|ku|la|in|the|at|by|after|before|around|tak|time|baad|pehle|बजे|को|में|के|बाद|तक|மணி|மணிக்கு|மேல)(?![\p{L}\p{M}])/gu, " "));
}

/** Morning / afternoon / evening from a word ("shaam") or a clock time ("10 baje", "4 pm"). */
export function parseSlot(raw: string): Slot | null {
  const text = slotText(raw);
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
  const b = /(?<![\d:])(\d{1,2})(?::\d{2})?\s*(?:baje|bje|மணி|बजे|o'?clock|oclock|mani|ish\b)/.exec(text)
    ?? /\b(?:after|before|around|by|till|until)\s+(\d{1,2})(?::\d{2})?(?!\s*(?:\d|[-/:]|st\b|nd\b|rd\b|th\b|days?|din|hours?|hrs?|min|weeks?|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))\b/.exec(text);
  return b ? slotOfBareHour(Number(b[1])) : null;
}

const SLOT_END_HOUR: Record<Slot, number> = { morning: 12, afternoon: 17, evening: LAST_SLOT_END_HOUR };

/** Has this slot already ended today? */
export function slotHasPassed(date: string, slot: Slot, now: Date = new Date()): boolean {
  const t = istNow(now);
  return date === t.ymd && t.hour >= SLOT_END_HOUR[slot];
}
