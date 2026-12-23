import type { Lang } from "../agent/i18n.js";

/**
 * Turns what we would write into what a person can listen to, and back. The wording still comes from the reviewed
 * templates in i18n.ts: this only drops what makes no sense aloud (links, "(yes/no)", STOP lines) and spells out
 * what a voice would garble (dates, pincodes).
 */

const MONTHS_FULL: Record<string, string> = {
  Jan: "January", Feb: "February", Mar: "March", Apr: "April", May: "May", Jun: "June", Jul: "July", Aug: "August", Sep: "September", Oct: "October", Nov: "November", Dec: "December",
};
const DAYS_FULL: Record<string, string> = { Sun: "Sunday", Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday" };

const DAY_NAMES: Record<Lang, string> = {
  en: "Sun|Mon|Tue|Wed|Thu|Fri|Sat",
  hinglish: "Ravivar|Somvar|Mangalvar|Budhvar|Guruvar|Shukravar|Shanivar",
  hi: "रविवार|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार",
  ta: "ஞாயிறு|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி",
};
const MONTH_NAMES: Record<Lang, string> = {
  en: "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec",
  hinglish: "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec",
  hi: "जनवरी|फ़रवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर",
  ta: "ஜனவரி|பிப்ரவரி|மார்ச்|ஏப்ரல்|மே|ஜூன்|ஜூலை|ஆகஸ்ட்|செப்டம்பர்|அக்டோபர்|நவம்பர்|டிசம்பர்",
};
const RUPEES: Record<Lang, string> = { en: "rupees", hinglish: "rupaye", hi: "रुपये", ta: "ரூபாய்" };
const OR: Record<Lang, string> = { en: "or", hinglish: "ya", hi: "या", ta: "அல்லது" };

const LINK_SPOKEN: Record<Lang, string> = {
  en: "The payment link is in your chat.",
  hinglish: "Payment link aapki chat mein hai.",
  hi: "पेमेंट लिंक आपकी चैट में है।",
  ta: "பேமெண்ட் லிங்க் உங்கள் சாட்டில் உள்ளது.",
};

/** On a call you say things, you do not send them. */
const SAY_NOT_SEND: Record<Lang, [RegExp, string][]> = {
  en: [[/\bplease send it\b/gi, "please tell me"], [/\bplease send\b/gi, "please tell me"], [/\bor send another\b/gi, "or tell me another"]],
  hinglish: [[/\bbhejiye\b/g, "bataiye"], [/\bbatayein\b/g, "bataiye"]],
  hi: [[/भेजें/g, "बताएँ"]],
  ta: [[/அனுப்புங்கள்/g, "சொல்லுங்கள்"]],
};

/** The voices we use are women's voices, so first-person Hindi verbs take the feminine form when spoken. */
const FEMININE: Partial<Record<Lang, [RegExp, string][]>> = {
  hinglish: [
    [/\bsakta hoon\b/g, "sakti hoon"], [/\bsakta\./g, "sakti."], [/\bbadal sakta\b/g, "badal sakti"], [/\bkehta hoon\b/g, "kehti hoon"], [/\brukta hoon\b/g, "rukti hoon"],
    [/\braha hoon\b/g, "rahi hoon"], [/\bkar dunga\b/g, "kar dungi"], [/\bnahi( kar)? paya\b/g, "nahi$1 payi"], [/\bSamajh gaya\b/g, "Samajh gayi"],
  ],
  hi: [
    [/सकता हूँ/g, "सकती हूँ"], [/बदल सकता/g, "बदल सकती"], [/कहता हूँ/g, "कहती हूँ"], [/रुकता हूँ/g, "रुकती हूँ"], [/रहा हूँ/g, "रही हूँ"], [/कर दूँगा/g, "कर दूँगी"],
    [/समझ नहीं पाया/g, "समझ नहीं पाई"], [/पूरा नहीं कर पाया/g, "पूरा नहीं कर पाई"], [/समझ गया/g, "समझ गई"],
  ],
};
/** ...but only where the speaker is the subject: "aapka order deliver nahi ho paya" stays as it is. */
const KEEP = /(ho|हो)( nahi| नहीं)? (paya|पाया)/;

function speakDates(text: string, lang: Lang): string {
  const one = `(${DAY_NAMES[lang]}) (\\d{1,2}) (${MONTH_NAMES[lang]})`;
  const run = new RegExp(`${one}(?:, (?:${DAY_NAMES[lang]}) \\d{1,2} (?:${MONTH_NAMES[lang]}))+`, "g");
  const day = (d: string) => (lang === "en" ? DAYS_FULL[d] ?? d : d);
  const month = (m: string) => (lang === "en" || lang === "hinglish" ? MONTHS_FULL[m] ?? m : m);
  return text
    // a list of days: nobody needs the month four times
    .replace(run, (list) => {
      const parts = list.split(", ").map((p) => { const [d, n] = p.split(" "); return `${day(d!)} ${n}`; });
      return `${parts.slice(0, -1).join(", ")} ${OR[lang]} ${parts[parts.length - 1]}`;
    })
    .replace(new RegExp(one, "g"), (_m, d: string, n: string, m: string) => `${day(d)} ${n} ${month(m)}`);
}

/** `quoteCodes`: Rumik reads digits in double quotes one by one. */
export function toSpoken(text: string, lang: Lang, opts: { quoteCodes?: boolean } = {}): string {
  let t = text.replace(/\n+/g, " ").replace(/\s*\p{Extended_Pictographic}\uFE0F?/gu, "");
  t = t.replace(/(Reply STOP to opt out\.|Band karne ke liye STOP likhein\.|बंद करने के लिए STOP लिखें।|நிறுத்த STOP என்று அனுப்புங்கள்\.)/g, "");
  t = t.replace(/[^.!?।:]*:\s*https?:\/\/\S+/g, ` ${LINK_SPOKEN[lang]}`).replace(/https?:\/\/\S+/g, "");
  t = t.replace(/\s*\((yes\/no|haan\/nahi|हाँ\/नहीं|ஆம்\/இல்லை)\)/g, "");
  t = t.replace(/\s*\((prepaid|प्रीपेड|ப்ரீபெய்ட்)\)/g, "");
  t = speakDates(t, lang);
  for (const [re, to] of SAY_NOT_SEND[lang]) t = t.replace(re, (m) => (/^[A-Z]/.test(m) ? to[0]!.toUpperCase() + to.slice(1) : to));
  t = t.split(/(?<=[.!?।])\s+/).map((s) => {
    if (KEEP.test(s)) return s;
    for (const [re, to] of FEMININE[lang] ?? []) s = s.replace(re, to);
    return s;
  }).join(" ");
  t = t.replace(/(\p{L}[\p{L}\p{M}]*)\/(\p{L}[\p{L}\p{M}]*)/gu, `$1 ${OR[lang]} $2`); // house/flat
  t = t.replace(/₹\s?([\d,]+)/g, (_m, n: string) => `${n.replace(/,/g, "")} ${RUPEES[lang]}`);
  t = t.replace(/(\d)-digit/g, "$1 digit");
  t = t.replace(/(?<!\d)(\d{6})(?!\d)/g, (_m, d: string) => (opts.quoteCodes ? `"${d.split("").join(" ")}"` : d.split("").join(" ")));
  // brackets become pauses
  t = t.replace(/([.!?।])\s*\(/g, "$1 ").replace(/\s*\(/g, ", ").replace(/\)\s*([.,!?।:])/g, "$1").replace(/\)\s*$/g, ".").replace(/\)\s*/g, ", ");
  return t.replace(/,\s*,/g, ",").replace(/\s+([.,!?।])/g, "$1").replace(/\s{2,}/g, " ").trim();
}

const BREAK = /(?<=[.!?।])\s+/;
const MAX_SENTENCE = 240;
const MIN_SENTENCE = 14;

/** One synthesis request per sentence, so the first words are heard while the rest is still being made. */
export function sentences(text: string): string[] {
  const merged: string[] = [];
  for (const p of text.split(BREAK).map((s) => s.trim()).filter(Boolean)) {
    const prev = merged[merged.length - 1];
    if (prev !== undefined && (prev.length < MIN_SENTENCE || p.length < MIN_SENTENCE) && prev.length + p.length < MAX_SENTENCE) merged[merged.length - 1] = `${prev} ${p}`;
    else merged.push(p);
  }
  const out: string[] = [];
  for (let s of merged) {
    while (s.length > MAX_SENTENCE) {
      const cut = s.lastIndexOf(" ", MAX_SENTENCE);
      out.push(s.slice(0, cut > 0 ? cut : MAX_SENTENCE).trim());
      s = s.slice(cut > 0 ? cut : MAX_SENTENCE).trim();
    }
    if (s) out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------------------
// what we heard
// ---------------------------------------------------------------------------

const DIGIT_WORDS: Record<string, string> = {
  zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  shunya: "0", ek: "1", do: "2", teen: "3", char: "4", chaar: "4", paanch: "5", panch: "5", chhe: "6", che: "6", chhah: "6", saat: "7", aath: "8", nau: "9",
  "शून्य": "0", "ज़ीरो": "0", "जीरो": "0", "एक": "1", "दो": "2", "तीन": "3", "चार": "4", "पांच": "5", "पाँच": "5", "छह": "6", "छः": "6", "छे": "6", "छै": "6", "सात": "7", "आठ": "8", "नौ": "9",
  "பூஜ்யம்": "0", "பூஜ்ஜியம்": "0", "ஜீரோ": "0", "ஒன்று": "1", "ஒண்ணு": "1", "இரண்டு": "2", "ரெண்டு": "2", "மூன்று": "3", "மூணு": "3", "நான்கு": "4", "நாலு": "4", "ஐந்து": "5", "அஞ்சு": "5",
  "ஆறு": "6", "ஏழு": "7", "எட்டு": "8", "ஒன்பது": "9", "ஒம்பது": "9",
};
const REPEAT: Record<string, number> = { double: 2, triple: 3, "डबल": 2, "ट्रिपल": 3, "டபுள்": 2 };

/**
 * People read a pincode digit by digit and the transcript may come back as "5 6 0 0 3 8", "five six double zero..."
 * or a mix. Runs of four or more spoken digits are joined; shorter ones ("do din", "one minute") are left alone.
 */
export function normalizeHeard(raw: string): string {
  const toks = raw.normalize("NFC").trim().split(/\s+/);
  const out: string[] = [];
  let i = 0;
  while (i < toks.length) {
    let digits = "";
    let words = 0;
    let j = i;
    let tail = "";
    while (j < toks.length) {
      const m = /^["'(]*(.*?)([.,;:!?।"')-]*)$/u.exec(toks[j]!)!;
      const w = m[1]!.toLowerCase();
      const times = REPEAT[w];
      if (times && j + 1 < toks.length) {
        const n = /^(.*?)([.,;:!?।"')-]*)$/u.exec(toks[j + 1]!)!;
        const d = DIGIT_WORDS[n[1]!.toLowerCase()] ?? (/^\d$/.test(n[1]!) ? n[1]! : null);
        if (!d) break;
        digits += d.repeat(times);
        tail = n[2]!;
        j += 2;
        words += 2;
      } else {
        const d = DIGIT_WORDS[w] ?? (/^\d{1,3}$/.test(w) || /^\d-\d(-\d)*$/.test(w) ? w.replace(/-/g, "") : null);
        if (!d) break;
        digits += d;
        tail = m[2]!;
        j++;
        words++;
      }
      if (/[.!?।]/.test(tail)) break;
      if (tail.includes(",") && /^\d{2,}/.test(toks[j] ?? "")) break; // "3 0 2, 12 A": two different numbers
    }
    // "24 25 26" is a list of dates, not a code
    const pairs = words * 2 === digits.length ? digits.match(/../g) ?? [] : [];
    const dates = pairs.length > 0 && pairs.length <= 4 && pairs.every((p) => Number(p) >= 1 && Number(p) <= 31);
    if (digits.length >= 4 && digits.length <= 10 && (words >= 4 || digits.length === 6) && !dates) {
      out.push(digits + tail.replace(/[,-]/g, ""));
      i = j;
    } else {
      out.push(toks[i]!);
      i++;
    }
  }
  return out.join(" ");
}

/** "English please", "Tamil mein boliye": asking for another language in as many words. */
export function asksForLanguage(text: string): Lang | null {
  const t = text.normalize("NFC").toLowerCase();
  if (t.split(/\s+/).length > 7) return null;
  if (/\benglish\b|\bangrezi\b|इंग्लिश|अंग्रेज़ी|अंग्रेजी|ஆங்கில|இங்கிலீஷ்/.test(t)) return "en";
  if (/\btamil\b|तमिल|தமிழ/.test(t)) return "ta";
  if (/\bhindi\b|हिंदी|हिन्दी|இந்தி|ஹிந்தி/.test(t)) return "hi";
  return null;
}

const HELLO = /^(hello|hallo|helo|hullo|hi|hey|namaste|namaskar|vanakkam|हेलो|हैलो|हलो|हाय|नमस्ते|नमस्कार|வணக்கம்|ஹலோ|ஹாய்|ஹெலோ)$/u;
/** Nothing but a greeting: "Hello?", "Hello, hello". */
export function isHello(text: string): boolean {
  const w = text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  return w.length > 0 && w.length <= 4 && w.every((x) => HELLO.test(x));
}

/** "Who is this?", "Kaun bol raha hai?" */
export function asksWho(text: string): boolean {
  const t = text.normalize("NFC").toLowerCase();
  if (t.split(/\s+/).length > 7) return false;
  return /\bwho('s| is| are)? (this|it|you|calling|speaking|that)\b|\bkaun (bol|hai|hain|baat)|कौन (बोल|है|हैं|बात)|(யார்|யாரு) ?(பேச|நீங்க|இது)|(நீங்க|இது)\S* (யார்|யாரு)/u.test(t);
}

// ---------------------------------------------------------------------------
// is it speech at all?
// ---------------------------------------------------------------------------

const FRAME = 480; // 30 ms at 16 kHz
const MIN_LOUD = 120;
const MIN_RATIO = 4;
const MIN_FRAMES = 6;

/**
 * Speech models invent sentences from silence and steady noise. Speech alternates between loud and quiet frames,
 * a fan does not, so anything without that rhythm is dropped before it is transcribed (or paid for).
 */
export function looksLikeSpeech(pcm: Buffer): boolean {
  const n = Math.floor(pcm.length / 2);
  const e: number[] = [];
  for (let s = 0; s + FRAME <= n; s += FRAME) {
    let sum = 0;
    for (let k = 0; k < FRAME; k++) {
      const v = pcm.readInt16LE((s + k) * 2);
      sum += v * v;
    }
    e.push(Math.sqrt(sum / FRAME));
  }
  if (e.length < MIN_FRAMES) return false;
  const sorted = [...e].sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.1)]!;
  const high = sorted[Math.floor(sorted.length * 0.9)]!;
  if (high < MIN_LOUD || high / Math.max(low, 1) < MIN_RATIO) return false;
  return e.filter((x) => x > Math.max(MIN_LOUD, low * MIN_RATIO)).length >= MIN_FRAMES - 1;
}

const INVENTED = [/thank(s| you) for watching/i, /subscribe/i, /देखने के लिए धन्यवाद/, /सब्सक्राइब/, /பார்த்ததற்கு நன்றி/];
const SCRIPT: Record<Lang, RegExp> = { en: /[a-z0-9]/i, hinglish: /[a-z0-9\p{Script=Devanagari}]/iu, hi: /[a-z0-9\p{Script=Devanagari}]/iu, ta: /[a-z0-9\p{Script=Tamil}]/iu };
/** Nothing in it, a stock phrase, or words in a script nobody on this call is using. */
export const looksInvented = (text: string, lang: Lang) => !/[\p{L}\p{N}]/u.test(text) || !SCRIPT[lang].test(text) || INVENTED.some((re) => re.test(text));
