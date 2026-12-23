import { normalizeDigits } from "./pii.js";

/**
 * Two hard rules live here:
 *  - isOptOut: explicit STOP requests, in four languages, checked BEFORE any model call.
 *  - promisesMoney: nothing we send may offer a refund, discount, cashback or free delivery.
 */

const clean = (s: string) => normalizeDigits(s.normalize("NFC").toLowerCase()).replace(/[“”"'`’‘]/g, "").trim();

const WHOLE_MESSAGE = new Set([
  "stop", "stop all", "stopall", "unsubscribe", "opt out", "optout", "opt-out", "end", "quit",
  "நிறுத்து", "நிறுத்துங்கள்", "நிறுத்துங்க", "बंद", "बंद करो", "रोको", "स्टॉप", "ஸ்டாப்",
]);

const PHRASES: RegExp[] = [
  /\b(un)?subscribe\b/,
  /\bopt[\s-]?out\b/,
  /\bstop\b.{0,30}\b(messag\w*|msgs?|sms|whatsapp|texts?|texting|calls?|calling|sending|contact\w*|bhejna|bhejo|karna|karo)\b/,
  /\b(messag\w*|msgs?|sms|whatsapp|texts?|calls?|calling)\b.{0,20}\bstop\b/,
  /\b(do\s?n'?o?t|dont|never)\s+(message|text|contact|call|msg|whatsapp)\b/,
  /\bremove\s+(my|me)\b.{0,15}\b(number|list|contact)\b/,
  /\b(messag\w*|msgs?|sms|whatsapp|calls?)\s*(karna\s*|bhejna\s*)?(band|bandh)\b/,
  /\bbhejna\s*(band|bandh)\b/,
  /\b(messag\w*|msgs?|sms|whatsapp)\s*(mat|math)\s*(bhejo|bhejna|karo|karna|kijiye)\b/,
  /\bmat\s*(bhejo|bhejna)\s*(messag\w*|msgs?)\b/,
  /(मैसेज|संदेश|मेसेज|एसएमएस|व्हाट्सएप|कॉल).{0,12}(बंद|मत)/,
  /बंद\s*कर(ो|दो)\s*(ये|यह)?\s*(मैसेज|संदेश)/,
  /(செய்தி|மெசேஜ்|மெசேஜ்கள்|எஸ்எம்எஸ்|அழைப்பு).{0,16}(அனுப்ப\s*வேண்டாம்|நிறுத்து|வேண்டாம்)/,
  /அனுப்பாதீ(ர்கள்|ங்க|ங்கள்)/,
  /\b(message|msg)\s*(anuppa|anupa)\w*\s*(vendam|vendaam|venda)\b/,
  /\bstop\s*pann\w*\b/,
  /\bopt\s+me\s+out\b/,
  /\bno\s*more\s+(texts?|messag\w*|msgs?|sms|whatsapp|calls?)\b/,
  /\b(messag\w*|msgs?|sms|whatsapp)\s*(nahi|nahin|nhi)\s*(chahiye|chaiye|chahie|bhejna|bhejo)\b/,
  /\bnumber\b.{0,16}\b(hata|hatao|hatado|delete|nikalo|nikal|thooki\w*|remove)\b/,
  /\b(messag\w*|msgs?|sms)\b.{0,16}\bniruth\w*/,
  /(मैसेज|संदेश|मेसेज).{0,10}नहीं\s*चाहिए/, /नंबर.{0,14}(हटा|डिलीट|निकाल)/,
];

/**
 * "Don't send" on its own is ambiguous: "mat bhejo" can mean the messages or the parcel ("kal mat bhejna, parso
 * aana"). It counts as an opt-out only when nothing in the message is about the delivery.
 */
const BARE_DONT_SEND = [
  /\bmat\s*(bhejo|bhejna)\b/, /(मत|ना)\s*भेज(ो|ना|िए)/, /\banupp?a\s*(vendam|vendaam|venam|venaam)\b/,
  // "STOP pls. ..." : the word on its own as a sentence, whatever comes after it
  /(?:^|[.!?\n]\s*)(?:pls\s+|please\s+)?stop(?:\s+(?:it|now|pls|plz|please|bro|bhai|yaar))*\s*(?:[.!\n]|$)/,
];
const ABOUT_DELIVERY = /\b(kal|aaj|parso|narso|subah|shaam|sham|dopahar|raat|order|parcel|saman|samaan|delivery|courier|abhi|baad|tak|din|ghar|address|pata|naalai\w*|nalai\w*|inniku|vaanga|veedu|veetla|send|bring|deliver|tomorrow|today)\b|कल|आज|परसों|सुबह|शाम|दोपहर|ऑर्डर|पार्सल|सामान|डिलीवरी|घर|पता|बाद/;

/** The stop is a place, or something for the rider to do: "near the bus stop", "stop at the gate and call me". */
const OTHER_STOP = /\b(bus|metro|auto|tram)\s*stop\b|\bstop\s+(at|near|outside|by|here|there|opposite|in\s+front)\b/g;

export function isOptOut(raw: string): boolean {
  const t = clean(raw).replace(/[.!?,;:।]+$/g, "").replace(OTHER_STOP, " ").trim();
  if (!t) return false;
  if (WHOLE_MESSAGE.has(t)) return true;
  if (BARE_DONT_SEND.some((re) => re.test(t)) && !ABOUT_DELIVERY.test(t)) return true;
  if (t.split(/\s+/).length <= 5 && /\bstop\b/.test(t) && !ABOUT_DELIVERY.test(t) && !/\b(at|the|gate|here|there|me)\b.*\bstop\b/.test(t)) return true;
  return PHRASES.some((re) => re.test(t));
}

const MONEY: RegExp[] = [
  /\brefunds?\b/, /\bdiscounts?\b/, /\bcash\s?back\b/, /\bcompensat\w+/, /\bcoupons?\b/, /\bvouchers?\b/,
  /\bfree\s+(of\s+charge|delivery|shipping|gift)\b/, /\bwaive\w*\b/, /\b\d{1,3}\s?%\s*(off|discount)\b/, /\bmoney[\s-]back\b/,
  /\bpaise\s+wapas\b/, /\bchh?oot\b/, /\bmuft\b/, /\breimburs\w+/, /\bprice\s+(drop|cut|reduction)\b/,
  /छूट/, /रिफंड/, /कैशबैक/, /पैसे\s*वापस/, /मुफ़्त|मुफ्त/, /मुआवज़ा|मुआवजा/,
  /தள்ளுபடி/, /ரீஃபண்ட்|ரிஃபண்ட்/, /இலவசம்/, /பணம்\s*திரும்ப/, /இழப்பீடு/,
];

/** True when the text offers or mentions money back, a discount, or free delivery. */
export function promisesMoney(text: string): boolean {
  const t = clean(text);
  return MONEY.some((re) => re.test(t));
}
