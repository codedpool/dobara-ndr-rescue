import type { ReasonCode, Slot } from "../tms/types.js";
import { classify, istNow, namesADay, parseDay, parseDayPhrase, parseSlot, slotHasPassed, slotIsSoft, slotMentions, validDates, withoutYesterday, type DayResult } from "./dates.js";
import { datesList, dateLabel, missingList, render, SLOT_LABEL, type Lang, type P, type TplKey } from "./i18n.js";
import { allows, fitLang, type BrandPolicy } from "./brand.js";
import { normalizeDigits } from "./pii.js";
import { leadingYes } from "./understand.js";
import type { Ctx, DialogueState, Outcome, Pending, StepResult, Understanding, WriteRequest } from "./types.js";

const CLARIFY_LIMIT = 3;
/** Unserviceable pincodes we ask again about before handing the conversation to a person. */
const UNSERVICEABLE_LIMIT = 2;
const SCHEDULE_REASONS: ReasonCode[] = ["CUSTOMER_NOT_REACHABLE", "FUTURE_DELIVERY_REQUESTED", "COD_NOT_READY", "CUSTOMER_REFUSED"];

// ---------------------------------------------------------------------------
// starting a conversation
// ---------------------------------------------------------------------------

export interface NdrContext {
  reason: ReasonCode;
  remark: string;
  brand: string;
  name: string;
  city: string;
  line1: string;
  pincode: string;
  preferredLanguage: string | null;
}

const TAMIL_CITIES = new Set(["chennai", "coimbatore", "madurai", "trichy", "salem"]);
const ENGLISH_CITIES = new Set(["bengaluru", "bangalore", "hyderabad", "pune"]);

const PREFERRED: Record<string, Lang> = {
  en: "en", english: "en",
  hi: "hi", hindi: "hi",
  hinglish: "hinglish", "hi-latn": "hinglish",
  ta: "ta", tamil: "ta",
};

export function preferredToLang(p: string | null | undefined): Lang | null {
  return p ? PREFERRED[p.trim().toLowerCase()] ?? null : null;
}

/** Languages for the opener. Unknown preference falls back to the city's usual language plus English. */
export function openerLangs(n: Pick<NdrContext, "preferredLanguage" | "city">, policy?: BrandPolicy): Lang[] {
  return [...new Set(usualLangs(n).map((l) => fitLang(l, policy)))];
}

function usualLangs(n: Pick<NdrContext, "preferredLanguage" | "city">): Lang[] {
  const known = preferredToLang(n.preferredLanguage);
  if (known) return [known];
  const city = n.city.trim().toLowerCase();
  if (TAMIL_CITIES.has(city)) return ["ta", "en"];
  if (ENGLISH_CITIES.has(city)) return ["en"];
  return ["hi", "en"];
}

const remarkFlags = (remark: string) => ({
  pincode: /pincode/i.test(remark),
  house: /house number|incomplete/i.test(remark),
  landmark: /landmark|locate/i.test(remark),
  notOrdered: /not ordered|never ordered/i.test(remark),
});

export function initialState(n: NdrContext): DialogueState {
  return {
    stage: "collecting",
    reason: n.reason,
    remark: n.remark,
    brand: n.brand,
    name: n.name.split(/\s+/)[0] ?? n.name,
    city: n.city,
    onFile: { line1: n.line1, pincode: n.pincode },
    lang: preferredToLang(n.preferredLanguage),
    langLocked: false,
    slots: {},
    pending: null,
    clarify: 0,
    outcome: null,
    decisions: 0,
  };
}

/** An address NDR whose brand keeps address changes with its own people: there is nothing for the agent to ask. */
export const deskOnly = (reason: ReasonCode, policy?: BrandPolicy): boolean => reason === "ADDRESS_ISSUE" && !allows(policy, "address");

function openerKey(n: NdrContext, policy?: BrandPolicy): TplKey {
  const f = remarkFlags(n.remark);
  if (deskOnly(n.reason, policy)) return "opener_address_desk";
  switch (n.reason) {
    case "CUSTOMER_NOT_REACHABLE": return "opener_not_reached";
    case "FUTURE_DELIVERY_REQUESTED": return "opener_future";
    case "ADDRESS_ISSUE": return f.pincode ? "opener_address_pincode" : f.house ? "opener_address_house" : "opener_address_landmark";
    case "CUSTOMER_REFUSED": return !allows(policy, "rto") ? "opener_refused_no_return" : f.notOrdered ? "opener_not_ordered" : "opener_refused";
    case "COD_NOT_READY": return allows(policy, "prepaid") ? "opener_cod_not_ready" : "opener_cod_day_only";
    default: return "opener_not_reached";
  }
}

export function buildOpener(n: NdrContext, now: Date, policy?: BrandPolicy): string {
  const key = openerKey(n, policy);
  const dates = validDates(now);
  return openerLangs(n, policy)
    .map((l) => render(key, l, { tone: policy?.tone, name: n.name.split(/\s+/)[0], brand: n.brand, pincode: n.pincode, dates: datesList(dates, l) }))
    .join("\n\n");
}

// ---------------------------------------------------------------------------
// reading the customer's message
// ---------------------------------------------------------------------------

export function replyLangFor(u: Understanding): Lang | null {
  switch (u.language) {
    case "en": return "en";
    case "hinglish": return "hinglish";
    case "hi": return u.script === "devanagari" ? "hi" : "hinglish";
    case "ta": return u.script === "tamil" ? "ta" : "en";
    default: return null;
  }
}

/** Fields we trust only if the customer actually wrote them. */
export function groundedIn(field: string | null, text: string): string | null {
  if (!field) return null;
  const norm = (s: string) => normalizeDigits(s.normalize("NFC").toLowerCase()).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const f = norm(field);
  if (!f) return null;
  const t = ` ${norm(text)} `;
  const tokens = f.split(" ");
  const hit = tokens.filter((tok) => t.includes(` ${tok} `) || t.includes(tok)).length;
  return hit / tokens.length >= 0.8 ? field.trim() : null;
}

/** Words that answer us but name no place. "இல்லை, flat 2D" must not become "near இல்லை". */
const NOT_A_PLACE = new Set(
  ("yes no nope yeah ok okay correct right same wrong please sir madam bhai bhaiya anna akka ji is it the my hai h ha haan han nahi nahin nhi nai sahi theek thik galat wahi " +
    "sorry oops maaf maafi kijiye karna pin pincode code landmark address new mannikkavum mannichidunga " +
    "माफ़ माफ कीजिए करना क्षमा पिन पिनकोड மன்னிக்கவும் மன்னிச்சிடுங்க சாரி பின்கோடு " +
    "aama aamaa aamam illa illai illaye sari seri thappu adhe hmm " +
    "हाँ हां हा जी नहीं नही सही ठीक गलत ग़लत वही है भाई ஆமா ஆமாம் ஆமாங்க ஆம் இல்ல இல்லை இல்லைங்க சரி சரிங்க தப்பு அதே").split(" ").map((w) => w.normalize("NFC")),
);

/** An address part the customer really wrote, and that says more than yes or no. */
function placeIn(field: string | null, text: string): string | null {
  const v = groundedIn(field, text);
  if (!v) return null;
  const words = v.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  return words.every((w) => NOT_A_PLACE.has(w)) ? null : v;
}

export function readPincode(text: string, u: Understanding): { pincode: string | null; bad: boolean } {
  const n = normalizeDigits(text);
  const six = /(?<!\d)([1-9]\d{5})(?!\d)/.exec(n);
  if (six) return { pincode: six[1]!, bad: false };
  // "560 038", "560-038": how pincodes are often typed
  const split = /(?<![\d-])([1-9]\d{2})[\s-](\d{3})(?![\d-])/.exec(n);
  if (split) return { pincode: split[1]! + split[2]!, bad: false };
  const fromModel = u.pincode ? normalizeDigits(u.pincode).replace(/\D/g, "") : "";
  if (fromModel && /^[1-9]\d{5}$/.test(fromModel) && n.includes(fromModel)) return { pincode: fromModel, bad: false };
  // "1100 53", "5 600 38": six digits with the spaces in the wrong place, and nothing but the pincode in that run
  for (const m of n.matchAll(/(?<![\d/-])\d+(?:[ ]\d+)+(?![\d/-])/g)) {
    const digits = m[0].replace(/ /g, "");
    if (/^[1-9]\d{5}$/.test(digits) && !/(?:no|flat|house|door|plot|room|shop|#)\W*$/i.test(n.slice(0, m.index))) return { pincode: digits, bad: false };
  }
  // a pincode-looking number that is not 6 digits (5 or 7 digits near the word "pin", or standalone)
  if (/pin\s*(?:code)?\D{0,6}\d{3,5}(?!\d)/i.test(n) || /pin\s*(?:code)?\D{0,6}\d{7,}/i.test(n) || (fromModel && /^\d{4,8}$/.test(fromModel) && n.includes(fromModel))) return { pincode: null, bad: true };
  if (/(?<![\d/])\d{5}(?![\d/])/.test(n) && u.intent !== "off_topic") return { pincode: null, bad: true };
  return { pincode: null, bad: false };
}

function readDay(text: string, u: Understanding, now: Date, known: boolean): DayResult {
  const fromText = parseDay(text, now);
  if (fromText.ok || fromText.reason !== "none") return fromText;
  // the model's phrase only counts if the customer actually wrote it: a fooled model cannot pick a day
  const phrase = groundedIn(u.datePhrase, withoutYesterday(text));
  if (!phrase) return fromText;
  const read = parseDayPhrase(phrase, now);
  if (read.ok || read.reason !== "none") return read;
  // words we have no rule for ("the day before Christmas", "agle din"): the model may point at one of the days on
  // offer. It can only choose from that list, never replace a day the customer already gave ("Thursday", then "after
  // the kids leave for school"), and the customer still confirms the date we read back.
  return !known && u.day && validDates(now).includes(u.day) && namesADay(phrase) ? classify(u.day, istNow(now).ymd) : read;
}

/**
 * Two different times in one message ("make it afternoon, morning I have a meeting") are settled by the model
 * only when it picks one of them; otherwise nobody guesses and the customer is asked.
 */
function readSlot(text: string, u: Understanding): { slot: Slot | null; ambiguous: boolean } {
  const said = slotMentions(text);
  if (said.length > 1) return u.slot && said.includes(u.slot) ? { slot: u.slot, ambiguous: false } : { slot: null, ambiguous: true };
  // "vendam kaalaila ... 6 ku", "7 baje": where our reading is a guess, the model has the rest of the sentence. It is
  // read back to the customer either way.
  const ours = parseSlot(text);
  if (ours && u.slot && ours !== u.slot && slotIsSoft(text)) return { slot: u.slot, ambiguous: false };
  return { slot: ours ?? (u.datePhrase ? parseSlot(u.datePhrase) : null) ?? u.slot ?? (u.anyTime ? "morning" : null), ambiguous: false };
}

/**
 * A house line we would ever write: it has a number, or reads like a street ("Bharathi salai, Madipakkam"), and is not
 * just the landmark again. A model that copies "bhai" into line1 and landmark must not turn into an address write.
 */
/** The house line without a pincode or a clock time: "sorry 110085" and "office ke baad 7 baje" hold no house number. */
const houseCore = (line1: string) =>
  normalizeDigits(line1).replace(/(?<!\d)[1-9]\d{2}\s?\d{3}(?!\d)/g, " ").replace(/(?<![\d/-])\d{1,2}(?:[:.]\d{2})?\s*(?:baje|bje|mani|manikku|ku|am|pm|o'?clock|बजे|மணி\S*)(?![\p{L}\p{M}])/giu, " ").trim();

function plausibleLine1(line1: string | null, landmark: string | null): string | null {
  if (!line1) return null;
  const core = houseCore(line1);
  const words = core.split(/[\s,]+/).filter(Boolean);
  if ((core.match(/\p{L}/gu) ?? []).length < 2) return null; // "625010" is a pincode, not a house
  if (/^\s*(near|opp\.?|opposite|behind|beside|next to|in front of)\b/i.test(line1)) return null; // that is a landmark
  if (!/\d/.test(core) && words.length < 3) return null;
  if (landmark && line1.trim().toLowerCase() === landmark.trim().toLowerCase()) return null;
  return line1;
}

/**
 * Strong signs the customer is giving an address, enough to leave the flow the courier's reason started:
 * a 6-digit pincode, or a house line with a number in it. A landmark alone or a stray word is not enough.
 */
/** A landmark names a place; one that carries a pincode is the model copying the whole message. */
function plausibleLandmark(landmark: string | null): string | null {
  if (!landmark) return null;
  if (/(?<!\d)[1-9]\d{2}\s?\d{3}(?!\d)/.test(normalizeDigits(landmark))) return null;
  // "near X" is how we read it back, so the customer's own "near" / "ke paas" / "pakkathula" comes off
  const bare = landmark
    .replace(/^\s*(near|opp\.?|opposite|behind|beside|next to)\s+/i, "")
    .replace(/\s+(opp\.?|opposite|near|behind|beside|nearby)\s*$/i, "")
    .replace(/\s*(ke\s+(paas|pass|saamne|samne|peeche|piche)|pakkathula|pakkathil|pakkam|ethiril|kitta|के\s*(पास|सामने|पीछे)|அருகில்|பக்கத்தில்|எதிரில்)\s*$/iu, "")
    .trim();
  return bare.length >= 2 ? bare : null;
}

const BEFORE_PLACE = /^\s*(?:near|opp\.?|opposite|behind|beside|next to|in front of)\s+(?:the\s+)?(.+)$/i;
const AFTER_PLACE = /^(.+?)\s+(?:ke\s+(?:paas|pass|saamne|samne|peeche|piche|bagal)|pakkathula|pakkathil|pakkam|ethiril|kitta|pinnadi|के\s*(?:पास|सामने|पीछे|बगल)|அருகில்|அருகே|பக்கத்தில்|எதிரில்|பின்னால்)(?![\p{L}\p{M}])/iu;
/** "near my house" says nothing about where the house is. */
const OWN_PLACE = /(?<![\p{L}\p{M}])(my|mere|mera|hamare|humare|our|ghar|house|home|veedu|veetu|veettu|enga|मेरे|हमारे|घर|வீடு|வீட்டு|எங்க|எங்கள்|என்)(?![\p{L}\p{M}])/iu;

/**
 * A landmark given in passing, inside the address itself ("Dmart ke peeche wali building, flat 702, ..."), when the
 * reading left it in the house line. Asking for it again would lose a customer who already told us.
 */
export function landmarkInAddress(text: string): string | null {
  for (const part of text.normalize("NFC").split(/[,;\n]+/)) {
    const place = (BEFORE_PLACE.exec(part) ?? AFTER_PLACE.exec(part))?.[1]?.trim();
    if (!place || place.split(/\s+/).length > 5 || OWN_PLACE.test(place)) continue;
    const ok = plausibleLandmark(placeIn(place, text));
    if (ok) return ok;
  }
  return null;
}

function addressIn(text: string, u: Understanding): boolean {
  const line1 = plausibleLine1(placeIn(u.line1, text), plausibleLandmark(placeIn(u.landmark, text)));
  return readPincode(text, u).pincode !== null || (line1 !== null && /\d/.test(houseCore(line1)));
}

// ---------------------------------------------------------------------------
// the state machine
// ---------------------------------------------------------------------------

/** The moment and the brand's rules: everything a sentence depends on besides the conversation itself. */
export interface Setting {
  now: Date;
  policy?: BrandPolicy;
}

function params(s: DialogueState, lang: Lang, { now, policy }: Setting, extra: P = {}): P {
  return { tone: policy?.tone, name: s.name, brand: s.brand, dates: datesList(validDates(now), lang), ...extra };
}

function reprompt(s: DialogueState, lang: Lang, at: Setting): string {
  const p = params(s, lang, at);
  if (s.stage === "confirming" && s.pending) {
    const gone = expired(s.pending, at.now);
    return gone ? render(gone, lang, p) : confirmText(s.pending, lang);
  }
  switch (s.reason) {
    case "ADDRESS_ISSUE": return render("reprompt_address", lang, p);
    case "CUSTOMER_REFUSED": return render(allows(at.policy, "rto") ? "reprompt_refused" : "reprompt_schedule", lang, p);
    case "COD_NOT_READY": return render(allows(at.policy, "prepaid") ? "reprompt_cod" : "reprompt_schedule", lang, p);
    default: return render("reprompt_schedule", lang, p);
  }
}

/** A slot we read back earlier that can no longer be booked, and what to say about it. */
function expired(pending: Pending, now: Date): TplKey | null {
  if (pending.kind !== "reattempt") return null;
  if (!classify(pending.date, istNow(now).ymd).ok) return "day_window";
  return slotHasPassed(pending.date, pending.slot, now) ? "slot_passed" : null;
}

function confirmText(pending: Pending, lang: Lang): string {
  switch (pending.kind) {
    case "reattempt": return render("confirm_reattempt", lang, { date: dateLabel(pending.date, lang), slot: SLOT_LABEL[lang][pending.slot] });
    case "address": return render("confirm_address", lang, { line1: pending.line1, landmark: pending.landmark, pincode: pending.pincode });
    case "prepaid": return render("confirm_prepaid", lang);
    case "rto": return render("confirm_rto", lang);
  }
}

const done = (s: DialogueState, outcome: Outcome, stage: DialogueState["stage"] = "done"): DialogueState => ({ ...s, stage, outcome, pending: null, clarify: 0 });

/**
 * Two things people ask before they answer: how much is due, and who we are. Both have a plain answer, and
 * "Sorry, I didn't get that" to "is this a scam?" loses the customer.
 */
const ASKS_AMOUNT = /\bhow much\b(?!\s*(time|longer|more time|long))|\bwhat('?s| is)( the)? (amount|price|total|cod)\b|\bkitn[aei]\b(?!\s*(baje|time|der|din|dino|bar|baar))|\b(evlo|evvalavu|evalo|yevlo)\b(?!\s*(neram|naal|time))|कितन[ाेी](?!\s*(बजे|देर|दिन|बार|टाइम|समय))|எவ்வளவு(?!\s*(நேரம்|நாள்))|எவ்ளோ(?!\s*(நேரம்|நாள்))/iu;
const ASKS_WHO = /\bwho('?s| is| are)? (this|u|you|dis)\b|\b(scam|fraud|fake|spam)\b|\b(kaun|kon|koun) (ho|hai|bol|baat)\b|\baap kaun\b|\b(yaaru|yaru|yaar) (idhu|ithu|neenga|pesuradhu|pesurathu)\b|\bneenga (yaaru|yaru)\b|कौन (हो|है|हैं|बोल|बात)|फ्रॉड|यह कौन|யார் (இது|நீங்க|பேசு)|நீங்க(ள்)? யார்|யாரு/iu;

function answerTo(text: string, lang: Lang, s: DialogueState, ctx: Ctx): string | null {
  const parts: string[] = [];
  if (ASKS_WHO.test(text)) parts.push(render("answer_who", lang, { brand: s.brand }));
  if (ctx.codAmount && s.outcome !== "prepaid" && ASKS_AMOUNT.test(text)) parts.push(render("answer_amount", lang, { amount: ctx.codAmount.toLocaleString("en-IN") }));
  return parts.length ? parts.join(" ") : null;
}

export async function step(prev: DialogueState, u: Understanding, text: string, ctx: Ctx): Promise<StepResult> {
  const r = await advance(prev, u, text, ctx);
  const ended = ["closed", "opted_out", "handed_off"].includes(r.state.stage) && !(r.handoff && r.state.clarify >= CLARIFY_LIMIT);
  if (ended || u.intent === "abuse" || u.intent === "discount") return r;
  const lang = r.state.lang ?? "en";
  const answer = answerTo(text, lang, prev, ctx);
  if (!answer) return r;
  // a question is not a misunderstanding: answer it, repeat ours, and don't count it towards the hand-over
  const lost = r.state.clarify > prev.clarify || u.intent === "off_topic";
  if (lost && prev.stage !== "done") {
    const state: DialogueState = { ...prev, lang: r.state.lang, langLocked: r.state.langLocked };
    return { state, replies: [`${answer} ${reprompt(state, lang, ctx)}`] };
  }
  return r.replies.length ? { ...r, replies: [`${answer} ${r.replies[0]!}`, ...r.replies.slice(1)] } : r;
}

async function advance(prev: DialogueState, u: Understanding, text: string, ctx: Ctx): Promise<StepResult> {
  let s: DialogueState = { ...prev, slots: { ...prev.slots } };
  const informative = !["yes", "no", "opt_out"].includes(u.intent) && text.trim().split(/\s+/).length >= 1;

  // language: lock on the first informative message, switch only on a clear change of script
  const spoken = replyLangFor(u);
  const detected = spoken && fitLang(spoken, ctx.policy);
  if (detected && informative) {
    if (!s.langLocked) s = { ...s, lang: detected, langLocked: true };
    else if ((u.script === "devanagari" && s.lang !== fitLang("hi", ctx.policy)) || (u.script === "tamil" && s.lang !== fitLang("ta", ctx.policy))) s = { ...s, lang: detected };
  }
  const lang: Lang = fitLang(s.lang ?? detected ?? "en", ctx.policy);
  if (s.lang && s.lang !== lang) s = { ...s, lang };
  const out = (key: TplKey, extra: P = {}) => render(key, lang, params(s, lang, ctx, extra));
  const rp = () => reprompt(s, lang, ctx);

  // -- things that apply in every stage ---------------------------------------
  if (u.intent === "opt_out") return optOut(s, lang, ctx);
  // the desk was about to approve a booking, and the customer has something to add: a person reads it first
  if (s.held && u.intent !== "yes") return { state: { ...s, held: false }, replies: [], handoff: { reason: "the customer wrote again before the booking was approved" } };
  if (s.stage === "closed" || s.stage === "opted_out" || s.stage === "handed_off") return { state: s, replies: [] };

  if (u.intent === "abuse") return { state: done(s, "closed", "closed"), replies: [out("abuse_close")], handoff: { reason: "abusive customer" } };
  if (u.intent === "human") return { state: done(s, "handed_off", "handed_off"), replies: [out("handoff_ack")], handoff: { reason: "customer asked for a person" } };
  if (u.intent === "discount") return { state: s, replies: [out(allows(ctx.policy, "rto") ? "no_promise" : "no_promise_no_return", { reprompt: rp() })] };
  if (u.intent === "off_topic") return { state: s, replies: [out("redirect", { reprompt: rp() })] };

  const known = s.stage !== "done" && (s.slots.date !== undefined || s.pending?.kind === "reattempt");
  const day = readDay(text, u, ctx.now, known);
  const { slot, ambiguous: slotUnclear } = readSlot(text, u);

  // -- finished conversations only reopen for concrete new details ------------
  if (s.stage === "done") {
    const concrete = day.ok || slot !== null || u.line1 !== null || u.intent === "refuse" || u.intent === "prepaid";
    if (!concrete) return { state: s, replies: [out("already_done")] };
    s = { ...s, stage: "collecting", pending: null, slots: {}, outcome: null };
  }

  // -- confirming -----------------------------------------------------------------
  if (s.stage === "confirming" && s.pending?.kind === "address") {
    const fixed = swapHouseNumber(s.pending.line1, text);
    if (fixed) {
      const pending: Pending = { ...s.pending, line1: fixed };
      return { state: { ...s, slots: { ...s.slots, line1: fixed }, pending, clarify: 0 }, replies: [confirmText(pending, lang)] };
    }
    const line1 = swapPart(s.pending.line1, text);
    const landmark = line1 ? null : swapPart(s.pending.landmark, text);
    if (line1 || landmark) {
      const pending: Pending = { ...s.pending, ...(line1 ? { line1 } : {}), ...(landmark ? { landmark } : {}) };
      return { state: { ...s, slots: { ...s.slots, line1: pending.line1, landmark: pending.landmark }, pending, clarify: 0 }, replies: [confirmText(pending, lang)] };
    }
  }
  if (s.stage === "confirming" && s.pending) {
    const changed = pendingChange(s, u, text, day, slot) || (s.pending.kind === "reattempt" && slotUnclear);
    // restating what we proposed is a yes: "haan cancel kar do" to a return, "send the link" to online payment
    const restated = (s.pending.kind === "rto" && u.intent === "refuse") || (s.pending.kind === "prepaid" && u.intent === "prepaid");
    if (changed) {
      const { slot: _old, ...rest } = s.slots;
      s = { ...s, stage: "collecting", pending: null, slots: slotUnclear ? rest : s.slots }; /* fall through and re-collect */
    }
    else if (u.intent === "yes" || restated) return execute(s, s.pending, lang, ctx);
    else if (u.intent === "refuse" && s.pending.kind !== "rto") return toRto(s, lang, ctx, text);
    else if (u.intent === "no") {
      s = { ...s, stage: "collecting", pending: null, slots: s.pending.kind === "reattempt" ? {} : { ...s.slots } };
      return { state: s, replies: [out("ask_change")] };
    } else if (u.intent === "prepaid" && s.pending.kind !== "prepaid") {
      return toPrepaid(s, lang, ctx);
    } else if (leadingYes(text, s, ctx.now)) {
      // "aama, kadaila kudunga": it starts with a yes and changes nothing we read back
      return execute(s, s.pending, lang, ctx);
    } else {
      return unclear(s, lang, ctx);
    }
  }

  // -- collecting -----------------------------------------------------------------
  // The courier's reason picks the opening question, not the answer: a customer on an address NDR may only want
  // another day, and one on a not-reachable NDR may have moved house or want to pay online.
  if (u.intent === "refuse") return toRto(s, lang, ctx, text);
  if (u.intent === "prepaid") return toPrepaid(s, lang, ctx);
  const onAddress = s.slots.line1 !== undefined || s.slots.landmark !== undefined || s.slots.pincode !== undefined;
  const onSchedule = s.slots.date !== undefined || s.slots.slot !== undefined;
  const schedule = day.ok || day.reason !== "none" || slot !== null || slotUnclear;
  const address = addressIn(text, u);
  // only a real address (a pincode, a numbered house) leaves the schedule; then it wins over a time-of-day word,
  // which is often part of a street name ("Shyam Vihar", "Malai Road")
  if (address) return collectAddress(s, u, text, lang, ctx);
  if (onSchedule || schedule) return collectSchedule(s, u, day, slot, lang, ctx, slotUnclear);
  if (onAddress) return collectAddress(s, u, text, lang, ctx);
  // "cod", "cash dunga": the customer picks cash over paying online, so the next question is when
  if (keepsCash(text)) return collectSchedule(s, u, day, slot, lang, ctx, slotUnclear, true);
  if (s.reason === "ADDRESS_ISSUE") return collectAddress(s, u, text, lang, ctx);
  if (SCHEDULE_REASONS.includes(s.reason)) return collectSchedule(s, u, day, slot, lang, ctx, slotUnclear);
  return unclear(s, lang, ctx);
}

/**
 * "No, flat is 403 not 304" / "304 nahi 403": swap one number in the house line we read back. Only when the number
 * being replaced is really in that line, and only once, so nothing else in the address moves.
 */
/**
 * The customer keeps cash on delivery ("cod", "cod karungi", "cash dunga", "नकद", "கேஷ்"), as opposed to having
 * no cash ("cash nahi hai", "no cash", "cash not ready"), which says nothing about how they want to pay.
 */
const KEEP_CASH = /(?<![\p{L}\p{N}])(cod|c\.o\.d|cash|nakad|naqad|nagad)(?![\p{L}\p{N}])|कैश|नकद|नक़द|கேஷ்|ரொக்க/iu;
const NO_CASH = /\b(no|without|don'?t have|dont have|do not have)\s+(any\s+)?(cash|cod)\b|\b(cash|cod)\s+(is\s+|abhi\s+|still\s+|ready\s+)?(nahi|nahin|nhi|nai|not|isn'?t|illa)\b|(कैश|नकद|नक़द)\s*(अभी\s*)?नहीं|(கேஷ்|காசு|பணம்)\s*இல்ல/iu;
export function keepsCash(text: string): boolean {
  const t = text.normalize("NFC").toLowerCase();
  return KEEP_CASH.test(t) && !NO_CASH.test(t);
}

export function swapHouseNumber(line1: string, text: string): string | null {
  const t = normalizeDigits(text);
  const n = "(\\d+[a-z]?(?:[/-]\\d+)?)";
  const pairs: [string, string][] = [];
  for (const m of t.matchAll(new RegExp(`${n}\\s*,?\\s*(?:and\\s+)?not\\s+${n}`, "gi"))) pairs.push([m[1]!, m[2]!]);
  for (const m of t.matchAll(new RegExp(`(?:not|nahi|nahin|nhi|नहीं)\\s+${n}\\s*,?\\s*(?:but|balki|it'?s|its|is|hai)?\\s*${n}`, "gi"))) pairs.push([m[2]!, m[1]!]);
  for (const m of t.matchAll(new RegExp(`${n}\\s*(?:nahi|nahin|nhi|illa|இல்லை?|नहीं)\\s*,?\\s*${n}`, "gi"))) pairs.push([m[2]!, m[1]!]);
  // the right number first, then what it is not: "flat 2D. 2C இல்லை", "403, 304 nahi"
  for (const m of t.matchAll(new RegExp(`${n}\\s*[,.;]\\s*${n}\\s*(?:nahi|nahin|nhi|illa|alla|இல்ல|அல்ல|नहीं)`, "gi"))) pairs.push([m[1]!, m[2]!]);
  for (const [want, wrong] of pairs) {
    if (want === wrong) continue;
    const re = new RegExp(`(?<![\\d/-])${wrong.replace(/[/-]/g, "\\$&")}(?![\\d/-])`, "gi");
    const hits = line1.match(re);
    if (hits && hits.length === 1) return line1.replace(re, want);
  }
  return null;
}

const NOT = "(?:nahi|nahin|nhi|illa|illai|alla|not|இல்லை?|அல்ல|नहीं|नही)";
/** What people put after the right words: "ground floor likho", "Williams Road-nnu maathunga", "तीसरी मंज़िल है, बाकी ठीक". */
const CORRECTION_TAIL = /(?:[\s,.!]+(?:hai|h|likho|likhiye|likh do|kar do|kardo|karo|kijiye|rakho|please|pls|plz|thanks|sir|bhai|maathunga|mathunga|maathi\S*|podunga|dhaan|than|है|लिखो|लिखिए|लिख दो|कर दो|करो|कर दीजिए|மாத்துங்க|மாற்றுங்கள்|மாத்து|போடுங்க|தான்))+\s*$/iu;

/**
 * "1st floor nahi, ground floor likho", "दूसरी नहीं तीसरी मंज़िल है", "Raja Colony illa, Williams Road": one part of the
 * address is wrong and the customer gives the right one. Only when the wrong words are in the line exactly once.
 */
export function swapPart(line: string, raw: string): string | null {
  const text = raw.normalize("NFC").trim();
  const src = line.normalize("NFC");
  const tidy = (v: string) => {
    let t = v.split(/[,.;!।]|\s-\s/)[0]!.trim();
    for (let i = 0; i < 3; i++) t = t.replace(CORRECTION_TAIL, "").trim();
    return t.replace(/(?<=\p{M}|\p{L})(?:-?nnu|ன்னு|னு)$/u, "").replace(/^(?:it'?s|its|actually|but|balki|wo|woh|adhu|அது|वो|बल्कि)\s+/i, "").trim();
  };
  const pairs: [string, string][] = [];
  const wrongFirst = new RegExp(`^(?:${NOT}[\\s,.]+|no[\\s,.]+)?(.{2,40}?)\\s+${NOT}[\\s,.]+(.{2,60})$`, "iu").exec(text);
  if (wrongFirst) pairs.push([wrongFirst[1]!.trim(), tidy(wrongFirst[2]!)]);
  const rightFirst = /^(?:no[\s,.]+)?(.{2,40}?)[\s,]+not\s+(.{2,40}?)[\s.!]*$/i.exec(text);
  if (rightFirst) pairs.push([rightFirst[2]!.trim(), tidy(rightFirst[1]!)]);
  for (const [wrong, right] of pairs) {
    if (!right || right.split(/\s+/).length > 6 || NOT_A_PLACE.has(right.toLowerCase()) || right.toLowerCase() === wrong.toLowerCase()) continue;
    const at = src.toLowerCase().indexOf(wrong.toLowerCase());
    if (at < 0 || src.toLowerCase().indexOf(wrong.toLowerCase(), at + 1) >= 0) continue;
    if (/[\p{L}\p{M}\p{N}]/u.test(src[at - 1] ?? " ") || /[\p{L}\p{M}\p{N}]/u.test(src[at + wrong.length] ?? " ")) continue;
    let after = src.slice(at + wrong.length);
    // "second [floor]" -> "third floor": the word after it was said again
    const last = right.split(/\s+/).at(-1)!;
    const next = /^\s+([\p{L}\p{M}\p{N}]+)/u.exec(after);
    if (next && next[1]!.toLowerCase() === last.toLowerCase() && right.includes(" ")) after = after.slice(next[0].length);
    return `${src.slice(0, at)}${right}${after}`;
  }
  return null;
}

/** "Flat 2D" after "Flat 2C, Sri Lakshmi Flats, 12th Cross Street" corrects the flat; the street stays. */
export function swapUnit(old: string, correction: string): string | null {
  const unit = /^\s*(flat|door|house|h|plot|apartment|apt|room|shop)\b[\s.]*(?:no\b|number\b|#)?[\s.:-]*(?:is\s+)?(\d+[a-z]?(?:[/-]\d+)?|[a-z][/-]?\d+)\s*$/i.exec(normalizeDigits(correction));
  if (!unit) return null;
  const re = new RegExp(`\\b(${unit[1]}\\b[\\s.]*(?:no\\b|number\\b|#)?[\\s.:-]*)(\\d+[a-z]?(?:[/-]\\d+)?|[a-z][/-]?\\d+)(?![\\p{L}\\p{N}])`, "iu");
  return re.test(old) ? old.replace(re, (_m, label: string) => `${label}${unit[2]!}`) : null;
}

function pendingChange(s: DialogueState, u: Understanding, text: string, day: DayResult, slot: Slot | null): boolean {
  const p = s.pending!;
  if (p.kind === "reattempt") return (day.ok && day.date !== p.date) || (slot !== null && slot !== p.slot) || (!day.ok && day.reason !== "none");
  // asked to confirm a return or online payment, the customer names a day or time instead: they want a delivery
  // ("ruko, wife bol rahi hai chahiye, kal shaam bhej do"); a later "haan" must not send the parcel back
  if ((p.kind === "rto" || p.kind === "prepaid") && u.intent !== "yes" && (day.ok || day.reason !== "none" || slot !== null)) return true;
  // asked to confirm online payment, they say they will pay cash after all
  // ("yes, online instead of cash" is still a yes)
  if (p.kind === "prepaid" && u.intent !== "yes" && u.intent !== "prepaid" && keepsCash(text)) return true;
  if (p.kind === "address") {
    const pin = readPincode(text, u);
    const l1 = placeIn(u.line1, text);
    const lm = placeIn(u.landmark, text);
    return (pin.pincode !== null && pin.pincode !== p.pincode) || pin.bad || (l1 !== null && l1 !== p.line1) || (lm !== null && lm !== p.landmark);
  }
  return false;
}

async function optOut(s: DialogueState, lang: Lang, ctx: Ctx): Promise<StepResult> {
  await ctx.execute({ action: "opt_out" }, s);
  return { state: { ...s, stage: "opted_out", outcome: "opt_out", pending: null }, replies: [render("optout_done", lang)] };
}

function unclear(s: DialogueState, lang: Lang, ctx: Ctx): StepResult {
  const clarify = s.clarify + 1;
  const next = { ...s, clarify };
  if (clarify >= CLARIFY_LIMIT) {
    return { state: done(next, "handed_off", "handed_off"), replies: [render("handoff_ack", lang)], handoff: { reason: "could not understand the customer" } };
  }
  return { state: next, replies: [render("clarify", lang, { reprompt: reprompt(next, lang, ctx) })] };
}

function toRto(s: DialogueState, lang: Lang, ctx: Ctx, text: string): StepResult {
  if (!allows(ctx.policy, "rto")) return { state: done(s, "handed_off", "handed_off"), replies: [render("handoff_ack", lang)], handoff: { reason: "return not allowed for this brand" } };
  const notOrdered = /never ordered|not ordered|didn'?t order|did not order|order hi nahi|order nahi kiya|ऑर्डर नहीं किया|ऑर्डर ही नहीं|ஆர்டர் செய்யவில்லை/i.test(text) || remarkFlags(s.remark).notOrdered;
  const pending: Pending = { kind: "rto", reason: notOrdered ? "customer says not ordered" : "customer refused delivery" };
  const next = { ...s, stage: "confirming" as const, pending, clarify: 0 };
  return { state: next, replies: [render("confirm_rto", lang)] };
}

function toPrepaid(s: DialogueState, lang: Lang, ctx: Ctx): StepResult {
  if (!allows(ctx.policy, "prepaid")) return { state: done(s, "handed_off", "handed_off"), replies: [render("handoff_ack", lang)], handoff: { reason: "prepaid not allowed for this brand" } };
  const pending: Pending = { kind: "prepaid" };
  return { state: { ...s, stage: "confirming", pending, clarify: 0 }, replies: [render("confirm_prepaid", lang)] };
}

async function collectSchedule(s: DialogueState, u: Understanding, day: DayResult, slot: Slot | null, lang: Lang, ctx: Ctx, slotUnclear = false, keepCash = false): Promise<StepResult> {
  const out = (key: TplKey, extra: P = {}) => render(key, lang, params(s, lang, ctx, extra));

  if (!day.ok && day.reason !== "none") {
    const key: TplKey = day.reason === "sunday" ? "day_sunday" : "day_window";
    const next = { ...s, slots: { ...s.slots, ...(slot ? { slot } : {}) } };
    return { state: next, replies: [out(key)] };
  }
  // "aaj" after the evening slot has ended: today is no longer on offer
  if (day.ok && !validDates(ctx.now).includes(day.date)) {
    return { state: { ...s, slots: { ...s.slots, ...(slot ? { slot } : {}) } }, replies: [out("slot_passed")] };
  }
  const slots = { ...s.slots, ...(day.ok ? { date: day.date } : {}), ...(slot ? { slot } : {}) };
  let next: DialogueState = { ...s, slots };

  if (slots.date && slots.slot) {
    if (slotHasPassed(slots.date, slots.slot, ctx.now)) {
      next = { ...next, slots: {} };
      return { state: next, replies: [out("slot_passed")] };
    }
    const pending: Pending = { kind: "reattempt", date: slots.date, slot: slots.slot };
    next = { ...next, stage: "confirming", pending, clarify: 0 };
    return { state: next, replies: [confirmText(pending, lang)] };
  }
  if (slots.date) return { state: { ...next, clarify: 0 }, replies: [out("ask_slot", { date: dateLabel(slots.date, lang) })] };
  if (slots.slot) return { state: { ...next, clarify: 0 }, replies: [out("ask_day", { slot: SLOT_LABEL[lang][slots.slot] })] };
  if (slotUnclear) return { state: { ...next, clarify: 0 }, replies: [out("ask_when")] };
  if (keepCash) return { state: { ...next, clarify: 0 }, replies: [out("keep_cash")] };
  void u;
  return unclear(next, lang, ctx);
}

async function collectAddress(s: DialogueState, u: Understanding, text: string, lang: Lang, ctx: Ctx): Promise<StepResult> {
  const out = (key: TplKey, extra: P = {}) => render(key, lang, params(s, lang, ctx, extra));
  if (!allows(ctx.policy, "address")) return { state: done(s, "handed_off", "handed_off"), replies: [out("handoff_ack")], handoff: { reason: "address change not allowed for this brand" } };

  const flags = remarkFlags(s.remark);
  const slots = { ...s.slots };
  const pin = readPincode(text, u);
  let landmark = plausibleLandmark(placeIn(u.landmark, text));
  const line1 = plausibleLine1(placeIn(u.line1, text), landmark);
  if (!landmark && !slots.landmark && line1 && /\d/.test(line1)) landmark = landmarkInAddress(text);
  if (line1) slots.line1 = (slots.line1 && swapUnit(slots.line1, line1)) ?? line1;
  if (landmark) slots.landmark = landmark;

  let pinProblem: "invalid" | "unserviceable" | null = pin.bad ? "invalid" : null;
  if (pin.pincode) {
    const check = await ctx.checkPincode(pin.pincode);
    if (!check.valid) pinProblem = "invalid";
    else if (!check.serviceable) {
      // often a typo or an old pincode: ask once more (another pincode or another address) before a person takes over
      const rejected = (s.unserviceable ?? 0) + 1;
      delete slots.pincode;
      if (rejected < UNSERVICEABLE_LIMIT) {
        return { state: { ...s, slots, unserviceable: rejected, clarify: 0 }, replies: [out("pincode_unserviceable_retry", { pincode: pin.pincode })] };
      }
      return {
        state: done({ ...s, slots, unserviceable: rejected }, "handed_off", "handed_off"),
        replies: [out("pincode_unserviceable", { pincode: pin.pincode })],
        handoff: { reason: `pincode ${pin.pincode} not serviceable` },
      };
    } else slots.pincode = pin.pincode;
  }
  if (pinProblem) {
    delete slots.pincode;
    return { state: { ...s, slots, clarify: 0 }, replies: [out("pincode_invalid")] };
  }

  const finalLine1 = slots.line1 ?? (flags.house ? undefined : s.onFile.line1);
  const finalPin = slots.pincode ?? (flags.pincode ? undefined : s.onFile.pincode);
  const missing: ("house" | "landmark" | "pincode")[] = [];
  if (!finalLine1 || (flags.house && slots.line1 && !/\d/.test(slots.line1))) missing.push("house");
  if (!slots.landmark) missing.push("landmark");
  if (!finalPin) missing.push("pincode");

  const gotNothing = !line1 && !landmark && !pin.pincode;
  if (gotNothing) return unclear({ ...s, slots }, lang, ctx);
  if (missing.length) return { state: { ...s, slots, clarify: 0 }, replies: [out("ask_address", { missing: missingList(missing, lang) })] };

  const pending: Pending = { kind: "address", line1: finalLine1!, landmark: slots.landmark!, pincode: finalPin!, city: s.city };
  const next: DialogueState = { ...s, slots, stage: "confirming", pending, clarify: 0 };
  return { state: next, replies: [confirmText(pending, lang)] };
}

async function execute(s: DialogueState, pending: Pending, lang: Lang, ctx: Ctx): Promise<StepResult> {
  // the brand may have changed its rules since we asked
  if (!allows(ctx.policy, pending.kind)) return { state: done(s, "handed_off", "handed_off"), replies: [render("handoff_ack", lang)], handoff: { reason: `${pending.kind} not allowed for this brand` } };
  // the yes can come hours after the question: a slot that has gone by is not booked. A write already under way is
  // finished whatever the time (see recoverUnanswered)
  const gone = expired(pending, ctx.now);
  if (gone && !ctx.underWay?.(pending)) {
    return { state: { ...s, stage: "collecting", pending: null, slots: {}, clarify: 0 }, replies: [render(gone, lang, params(s, lang, ctx))] };
  }
  if (pending.kind === "reattempt" && ctx.policy?.approval) {
    return {
      state: { ...s, stage: "handed_off", outcome: "handed_off", held: true, clarify: 0 },
      replies: [render("reattempt_held", lang, { date: dateLabel(pending.date, lang), slot: SLOT_LABEL[lang][pending.slot] })],
      handoff: { reason: "booking waiting for approval" },
    };
  }
  const req: WriteRequest =
    pending.kind === "reattempt" ? { action: "reattempt", date: pending.date, slot: pending.slot }
    : pending.kind === "address" ? { action: "address", line1: pending.line1, landmark: pending.landmark, city: pending.city, pincode: pending.pincode }
    : pending.kind === "prepaid" ? { action: "prepaid" }
    : { action: "rto", reason: pending.reason };

  const withDecision = { ...s, decisions: s.decisions + 1 };
  const res = await ctx.execute(req, withDecision);
  if (!res.ok) {
    return { state: done(withDecision, "handed_off", "handed_off"), replies: [render("write_failed", lang)], handoff: { reason: `write failed: ${res.reason}` } };
  }
  return settled(withDecision, pending, lang, ctx.policy, res.link ?? undefined);
}

/** The TMS has it: close the conversation on that outcome and tell the customer. */
export function settled(withDecision: DialogueState, pending: Pending, lang: Lang, policy: BrandPolicy | undefined, link?: string): { state: DialogueState; replies: string[] } {
  const tone = policy?.tone;
  switch (pending.kind) {
    case "reattempt":
      return { state: done(withDecision, "reattempt"), replies: [render("reattempt_done", lang, { tone, date: dateLabel(pending.date, lang), slot: SLOT_LABEL[lang][pending.slot] })] };
    case "address":
      return { state: done(withDecision, "address_update"), replies: [render("address_done", lang, { tone, line1: pending.line1, landmark: pending.landmark, pincode: pending.pincode })] };
    case "prepaid":
      return { state: done(withDecision, "prepaid"), replies: [render("prepaid_done", lang, { link })] };
    case "rto":
      return { state: done(withDecision, "rto"), replies: [render("rto_done", lang)] };
  }
}

/** Reminder, sent once when the customer has not replied. */
export function reminderText(s: DialogueState, now: Date, policy?: BrandPolicy): string {
  const lang = fitLang(s.lang ?? "en", policy);
  return render("reminder", lang, params(s, lang, { now, policy }, { reprompt: reprompt(s, lang, { now, policy }) }));
}

/** What the agent says at the start of a call, or when the line goes quiet: always ends with the question we are on. */
export function callPrompt(key: "call_open" | "call_again" | "call_hello" | "call_still_there", s: DialogueState, now: Date, policy?: BrandPolicy): string {
  const lang = fitLang(s.lang ?? "en", policy);
  return render(key, lang, params(s, lang, { now, policy }, { reprompt: reprompt(s, lang, { now, policy }) }));
}

export { classify, istNow };
