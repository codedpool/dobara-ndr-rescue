import type { Slot } from "../tms/types.js";
import type { Tone } from "./brand.js";
import { dowOf } from "./dates.js";

/**
 * Every customer-facing sentence lives here, reviewed per language.
 * The model never writes replies, so a reply can never promise money,
 * invent a policy, or leak data it was not given.
 */
export type Lang = "en" | "hinglish" | "hi" | "ta";
export const LANGS: Lang[] = ["en", "hinglish", "hi", "ta"];

export interface P {
  tone?: Tone;
  name?: string;
  brand?: string;
  amount?: string;
  dates?: string;
  date?: string;
  slot?: string;
  line1?: string;
  landmark?: string;
  pincode?: string;
  missing?: string;
  link?: string;
  reprompt?: string;
}

type Tpl = Record<Lang, (p: P) => string>;

const STOP: Record<Lang, string> = {
  en: "Reply STOP to opt out.",
  hinglish: "Band karne ke liye STOP likhein.",
  hi: "बंद करने के लिए STOP लिखें।",
  ta: "நிறுத்த STOP என்று அனுப்புங்கள்.",
};

/** Who is writing. The one line whose manner a brand chooses; what follows it is the same for everyone. */
const HELLO: Record<Tone, Tpl> = {
  standard: {
    en: (p) => `Hi ${p.name}, this is ${p.brand} delivery support.`,
    hinglish: (p) => `Hi ${p.name}, main ${p.brand} delivery support se hoon.`,
    hi: (p) => `नमस्ते ${p.name}, यह ${p.brand} डिलीवरी सपोर्ट की ओर से संदेश है।`,
    ta: (p) => `வணக்கம் ${p.name}, இது ${p.brand} டெலிவரி சப்போர்ட்.`,
  },
  warm: {
    en: (p) => `Hey ${p.name}! 👋 It's the ${p.brand} delivery team.`,
    hinglish: (p) => `Hey ${p.name}! 👋 Hum ${p.brand} delivery team se hain.`,
    hi: (p) => `हाय ${p.name}! 👋 हम ${p.brand} डिलीवरी टीम से हैं।`,
    ta: (p) => `ஹாய் ${p.name}! 👋 நாங்கள் ${p.brand} டெலிவரி டீம்.`,
  },
  formal: {
    en: (p) => `Dear ${p.name}, this is a message from the ${p.brand} delivery team.`,
    hinglish: (p) => `Namaste ${p.name} ji, yeh ${p.brand} delivery team ka sandesh hai.`,
    hi: (p) => `नमस्ते ${p.name} जी, यह ${p.brand} डिलीवरी टीम का संदेश है।`,
    ta: (p) => `மதிப்பிற்குரிய ${p.name}, இது ${p.brand} டெலிவரி குழுவின் செய்தி.`,
  },
};
const hello: Tpl = {
  en: (p) => HELLO[p.tone ?? "standard"].en(p),
  hinglish: (p) => HELLO[p.tone ?? "standard"].hinglish(p),
  hi: (p) => HELLO[p.tone ?? "standard"].hi(p),
  ta: (p) => HELLO[p.tone ?? "standard"].ta(p),
};

const WEEKDAY: Record<Lang, string[]> = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  hinglish: ["Ravivar", "Somvar", "Mangalvar", "Budhvar", "Guruvar", "Shukravar", "Shanivar"],
  hi: ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"],
  ta: ["ஞாயிறு", "திங்கள்", "செவ்வாய்", "புதன்", "வியாழன்", "வெள்ளி", "சனி"],
};
const MONTH: Record<Lang, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  hinglish: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  hi: ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
  ta: ["ஜனவரி", "பிப்ரவரி", "மார்ச்", "ஏப்ரல்", "மே", "ஜூன்", "ஜூலை", "ஆகஸ்ட்", "செப்டம்பர்", "அக்டோபர்", "நவம்பர்", "டிசம்பர்"],
};
export const SLOT_LABEL: Record<Lang, Record<Slot, string>> = {
  en: { morning: "morning", afternoon: "afternoon", evening: "evening" },
  hinglish: { morning: "subah", afternoon: "dopahar", evening: "shaam" },
  hi: { morning: "सुबह", afternoon: "दोपहर", evening: "शाम" },
  ta: { morning: "காலை", afternoon: "மதியம்", evening: "மாலை" },
};

export function dateLabel(ymd: string, lang: Lang): string {
  const m = Number(ymd.slice(5, 7)) - 1;
  const d = Number(ymd.slice(8, 10));
  return `${WEEKDAY[lang][dowOf(ymd)]} ${d} ${MONTH[lang][m]}`;
}
/** Tap-to-answer buttons shown under a confirmation question: [yes, no]. Both are read without the model. */
export const QUICK_REPLIES: Record<Lang, [string, string]> = {
  en: ["Yes, correct", "No, change it"],
  hinglish: ["Haan, sahi hai", "Nahi, badalna hai"],
  hi: ["हाँ, सही है", "नहीं, बदलना है"],
  ta: ["ஆம், சரி", "இல்லை, மாற்றணும்"],
};

export const datesList = (ymds: string[], lang: Lang) => ymds.map((d) => dateLabel(d, lang)).join(", ");

const MISSING: Record<Lang, Record<"house" | "landmark" | "pincode", string>> = {
  en: { house: "house/flat number", landmark: "a nearby landmark", pincode: "the 6-digit pincode" },
  hinglish: { house: "ghar/flat number", landmark: "paas ka landmark", pincode: "6 digit ka pincode" },
  hi: { house: "मकान/फ्लैट नंबर", landmark: "पास का कोई लैंडमार्क", pincode: "6 अंकों का पिनकोड" },
  ta: { house: "வீடு/ஃப்ளாட் எண்", landmark: "அருகிலுள்ள அடையாளம்", pincode: "6 இலக்க பின்கோடு" },
};
export function missingList(parts: ("house" | "landmark" | "pincode")[], lang: Lang): string {
  return parts.map((p) => MISSING[lang][p]).join(lang === "en" ? ", " : ", ");
}

export const T = {
  // ---- openers (first message, per failure reason) ------------------------
  opener_not_reached: {
    en: (p) => `${hello.en(p)} We tried to deliver your order but couldn't reach you. When should we try again? Please pick a day (${p.dates}) and a time: morning, afternoon or evening. ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Hum aapka order dene aaye the par aap tak pahunch nahi paaye. Dobara kab try karein? Din batayein (${p.dates}) aur time: subah, dopahar ya shaam. ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} हम आपका ऑर्डर देने आए थे, लेकिन आपसे संपर्क नहीं हो पाया। हम दोबारा कब आएँ? कृपया दिन (${p.dates}) और समय बताएँ: सुबह, दोपहर या शाम। ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} உங்கள் ஆர்டரை டெலிவரி செய்ய வந்தோம், ஆனால் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எப்போது வரலாம்? நாள் (${p.dates}) மற்றும் நேரம்: காலை, மதியம் அல்லது மாலை என்று சொல்லுங்கள். ${STOP.ta}`,
  },
  opener_future: {
    en: (p) => `${hello.en(p)} You asked us to deliver your order later. Which day (${p.dates}) and time (morning, afternoon or evening) suits you? ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Aapne order baad mein dene ko kaha tha. Kaun sa din (${p.dates}) aur time (subah, dopahar ya shaam) theek rahega? ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} आपने ऑर्डर बाद में देने को कहा था। कौन-सा दिन (${p.dates}) और समय (सुबह, दोपहर या शाम) ठीक रहेगा? ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} ஆர்டரைப் பிறகு டெலிவரி செய்யச் சொல்லியிருந்தீர்கள். எந்த நாள் (${p.dates}) மற்றும் நேரம் (காலை, மதியம் அல்லது மாலை) வசதியாக இருக்கும்? ${STOP.ta}`,
  },
  opener_address_pincode: {
    en: (p) => `${hello.en(p)} The pincode on your address (${p.pincode}) didn't match the area, so we couldn't deliver. Please send the correct 6-digit pincode, with your full address and a nearby landmark if you can. ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Aapke address ka pincode (${p.pincode}) area se match nahi hua, isliye delivery nahi ho payi. Sahi 6 digit pincode bhejiye, aur ho sake to poora address aur paas ka landmark bhi. ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} आपके पते का पिनकोड (${p.pincode}) इलाके से मेल नहीं खाया, इसलिए डिलीवरी नहीं हो पाई। कृपया सही 6 अंकों का पिनकोड भेजें, और हो सके तो पूरा पता और पास का लैंडमार्क भी। ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} உங்கள் முகவரியின் பின்கோடு (${p.pincode}) பகுதியுடன் பொருந்தவில்லை, அதனால் டெலிவரி செய்ய முடியவில்லை. சரியான 6 இலக்க பின்கோடை அனுப்புங்கள்; முடிந்தால் முழு முகவரியையும் அருகிலுள்ள அடையாளத்தையும் சேர்த்து அனுப்புங்கள். ${STOP.ta}`,
  },
  opener_address_house: {
    en: (p) => `${hello.en(p)} Your delivery address looks incomplete, the house/flat number is missing. Please send your full address with the house or flat number, a nearby landmark and the pincode. ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Aapka address adhoora lag raha hai, ghar/flat number nahi hai. Kripya ghar ya flat number ke saath poora address, paas ka landmark aur pincode bhejiye. ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} आपका पता अधूरा लग रहा है, मकान/फ्लैट नंबर नहीं है। कृपया मकान या फ्लैट नंबर के साथ पूरा पता, पास का लैंडमार्क और पिनकोड भेजें। ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} உங்கள் முகவரி முழுமையாக இல்லை, வீடு/ஃப்ளாட் எண் இல்லை. வீடு அல்லது ஃப்ளாட் எண்ணுடன் முழு முகவரி, அருகிலுள்ள அடையாளம் மற்றும் பின்கோடை அனுப்புங்கள். ${STOP.ta}`,
  },
  opener_address_landmark: {
    en: (p) => `${hello.en(p)} Our courier couldn't locate your address. Please share a nearby landmark (and the pincode if you can). ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Hamare courier ko aapka address mil nahi paya. Kripya paas ka koi landmark bataiye (aur ho sake to pincode bhi). ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} हमारे कूरियर को आपका पता नहीं मिल पाया। कृपया पास का कोई लैंडमार्क बताएँ (और हो सके तो पिनकोड भी)। ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} எங்கள் கூரியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை. அருகிலுள்ள ஒரு அடையாளத்தைச் சொல்லுங்கள் (முடிந்தால் பின்கோடும்). ${STOP.ta}`,
  },
  opener_refused: {
    en: (p) => `${hello.en(p)} Your order couldn't be delivered because it was refused at the door. Would you like a new delivery attempt (tell me a day and time) or should we return the order? ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Aapka order darwaze par mana kar diya gaya, isliye deliver nahi hua. Kya naya delivery attempt chahiye (din aur time batayein) ya order wapas bhej dein? ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} आपका ऑर्डर दरवाज़े पर मना कर दिया गया, इसलिए डिलीवर नहीं हुआ। क्या आप नई डिलीवरी चाहते हैं (दिन और समय बताएँ) या ऑर्डर वापस भेज दें? ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} உங்கள் ஆர்டர் வாசலில் மறுக்கப்பட்டதால் டெலிவரி ஆகவில்லை. புதிய டெலிவரி முயற்சி வேண்டுமா (நாள், நேரம் சொல்லுங்கள்) அல்லது ஆர்டரைத் திருப்பி அனுப்பவா? ${STOP.ta}`,
  },
  opener_not_ordered: {
    en: (p) => `${hello.en(p)} We were told you didn't place this order. If it is yours, tell me a day and time and we'll deliver it; if not, we'll send it back. What would you like? ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Hamein bataya gaya ki aapne ye order nahi kiya. Agar ye aapka hai to din aur time batayein, hum deliver kar denge; nahi to wapas bhej denge. Aap kya chahte hain? ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} हमें बताया गया कि आपने यह ऑर्डर नहीं किया। अगर यह आपका है तो दिन और समय बताएँ, हम डिलीवर कर देंगे; नहीं तो वापस भेज देंगे। आप क्या चाहते हैं? ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} நீங்கள் இந்த ஆர்டரைச் செய்யவில்லை என்று எங்களுக்குத் தெரிவிக்கப்பட்டது. இது உங்களுடையது என்றால் நாள், நேரம் சொல்லுங்கள், டெலிவரி செய்வோம்; இல்லையென்றால் திருப்பி அனுப்புவோம். என்ன செய்யலாம்? ${STOP.ta}`,
  },
  opener_cod_not_ready: {
    en: (p) => `${hello.en(p)} You didn't have cash ready at delivery. You can pay online instead (I'll switch the order to prepaid and send a payment link), or pick a new day (${p.dates}) and time to pay cash. What works for you? ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Delivery ke time aapke paas cash ready nahi tha. Aap online pay kar sakte hain (main order prepaid kar dunga aur payment link bhej dunga), ya naya din (${p.dates}) aur time chunein. Aapko kya theek rahega? ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} डिलीवरी के समय आपके पास नकद तैयार नहीं था। आप ऑनलाइन भुगतान कर सकते हैं (मैं ऑर्डर प्रीपेड कर दूँगा और पेमेंट लिंक भेज दूँगा), या नया दिन (${p.dates}) और समय चुनें। आपको क्या ठीक रहेगा? ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} டெலிவரி நேரத்தில் உங்களிடம் பணம் தயாராக இல்லை. ஆன்லைனில் செலுத்தலாம் (ஆர்டரை ப்ரீபெய்டாக மாற்றி பேமெண்ட் லிங்க் அனுப்புவேன்), அல்லது புதிய நாள் (${p.dates}) மற்றும் நேரத்தைத் தேர்ந்தெடுங்கள். எது வசதி? ${STOP.ta}`,
  },
  // the same openings for brands that do not let the agent offer one of the options
  opener_cod_day_only: {
    en: (p) => `${hello.en(p)} You didn't have cash ready at delivery. When should we come again? Please pick a day (${p.dates}) and a time: morning, afternoon or evening. ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Delivery ke time aapke paas cash ready nahi tha. Hum dobara kab aayein? Din batayein (${p.dates}) aur time: subah, dopahar ya shaam. ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} डिलीवरी के समय आपके पास नकद तैयार नहीं था। हम दोबारा कब आएँ? कृपया दिन (${p.dates}) और समय बताएँ: सुबह, दोपहर या शाम। ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} டெலிவரி நேரத்தில் உங்களிடம் பணம் தயாராக இல்லை. மீண்டும் எப்போது வரலாம்? நாள் (${p.dates}) மற்றும் நேரம்: காலை, மதியம் அல்லது மாலை என்று சொல்லுங்கள். ${STOP.ta}`,
  },
  opener_refused_no_return: {
    en: (p) => `${hello.en(p)} Your order couldn't be delivered at the door. If you'd like it, pick a day (${p.dates}) and a time: morning, afternoon or evening. If something is wrong, tell me and our support team will contact you. ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Aapka order darwaze par deliver nahi ho paya. Agar order chahiye to din (${p.dates}) aur time batayein: subah, dopahar ya shaam. Agar koi dikkat hai to bataiye, hamari support team aapse sampark karegi. ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} आपका ऑर्डर दरवाज़े पर डिलीवर नहीं हो पाया। अगर ऑर्डर चाहिए तो दिन (${p.dates}) और समय बताएँ: सुबह, दोपहर या शाम। अगर कोई दिक्कत है तो बताएँ, हमारी सपोर्ट टीम आपसे संपर्क करेगी। ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} உங்கள் ஆர்டரை வாசலில் டெலிவரி செய்ய முடியவில்லை. ஆர்டர் வேண்டுமென்றால் நாள் (${p.dates}) மற்றும் நேரம் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை. ஏதேனும் பிரச்சனை என்றால் சொல்லுங்கள், எங்கள் சப்போர்ட் குழு தொடர்பு கொள்ளும். ${STOP.ta}`,
  },
  opener_address_desk: {
    en: (p) => `${hello.en(p)} We couldn't deliver because there is a problem with the address. Our support team will contact you to correct it. ${STOP.en}`,
    hinglish: (p) => `${hello.hinglish(p)} Address mein kuch dikkat hone ki wajah se delivery nahi ho payi. Ise theek karne ke liye hamari support team aapse sampark karegi. ${STOP.hinglish}`,
    hi: (p) => `${hello.hi(p)} पते में कुछ दिक्कत होने की वजह से डिलीवरी नहीं हो पाई। इसे ठीक करने के लिए हमारी सपोर्ट टीम आपसे संपर्क करेगी। ${STOP.hi}`,
    ta: (p) => `${hello.ta(p)} முகவரியில் ஒரு பிரச்சனை இருப்பதால் டெலிவரி செய்ய முடியவில்லை. அதைச் சரிசெய்ய எங்கள் சப்போர்ட் குழு உங்களைத் தொடர்பு கொள்ளும். ${STOP.ta}`,
  },

  // ---- scheduling ----------------------------------------------------------
  ask_slot: {
    en: (p) => `Got it, ${p.date}. Which time suits you: morning, afternoon or evening?`,
    hinglish: (p) => `Theek hai, ${p.date}. Kaun sa time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `ठीक है, ${p.date}। कौन-सा समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `சரி, ${p.date}. எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  ask_day: {
    en: (p) => `Noted, ${p.slot}. Which day should we come? (${p.dates})`,
    hinglish: (p) => `Theek hai, ${p.slot}. Kaun sa din rahega? (${p.dates})`,
    hi: (p) => `ठीक है, ${p.slot}। कौन-सा दिन रहेगा? (${p.dates})`,
    ta: (p) => `சரி, ${p.slot}. எந்த நாள் வரலாம்? (${p.dates})`,
  },
  ask_when: {
    en: (p) => `Please tell me a day (${p.dates}) and a time: morning, afternoon or evening.`,
    hinglish: (p) => `Kripya din (${p.dates}) aur time batayein: subah, dopahar ya shaam.`,
    hi: (p) => `कृपया दिन (${p.dates}) और समय बताएँ: सुबह, दोपहर या शाम।`,
    ta: (p) => `நாள் (${p.dates}) மற்றும் நேரம் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை.`,
  },
  keep_cash: {
    en: (p) => `Sure, it stays cash on delivery. Which day (${p.dates}) and time suits you: morning, afternoon or evening?`,
    hinglish: (p) => `Theek hai, payment cash on delivery hi rahega. Kaun sa din (${p.dates}) aur time: subah, dopahar ya shaam?`,
    hi: (p) => `ठीक है, भुगतान कैश ऑन डिलीवरी ही रहेगा। कौन-सा दिन (${p.dates}) और समय: सुबह, दोपहर या शाम?`,
    ta: (p) => `சரி, கேஷ் ஆன் டெலிவரியாகவே இருக்கும். எந்த நாள் (${p.dates}), எந்த நேரம்: காலை, மதியம் அல்லது மாலை?`,
  },
  day_sunday: {
    en: (p) => `We don't deliver on Sundays. Could you pick another day? (${p.dates})`,
    hinglish: (p) => `Hum Ravivar ko delivery nahi karte. Kripya koi aur din chunein. (${p.dates})`,
    hi: (p) => `हम रविवार को डिलीवरी नहीं करते। कृपया कोई और दिन चुनें। (${p.dates})`,
    ta: (p) => `ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. வேறு நாளைத் தேர்ந்தெடுங்கள். (${p.dates})`,
  },
  day_window: {
    en: (p) => `I can only book from today up to 3 days ahead. Please pick one of these days: ${p.dates}.`,
    hinglish: (p) => `Main sirf aaj se 3 din ke andar book kar sakta hoon. Inmein se koi din chunein: ${p.dates}.`,
    hi: (p) => `मैं केवल आज से 3 दिन के भीतर बुक कर सकता हूँ। इनमें से कोई दिन चुनें: ${p.dates}।`,
    ta: (p) => `இன்று முதல் 3 நாட்களுக்குள் மட்டுமே பதிவு செய்ய முடியும். இவற்றில் ஒரு நாளைத் தேர்ந்தெடுங்கள்: ${p.dates}.`,
  },
  slot_passed: {
    en: (p) => `That time has already passed today. Please pick another time or day (${p.dates}).`,
    hinglish: (p) => `Aaj ka wo time nikal chuka hai. Kripya koi aur time ya din chunein (${p.dates}).`,
    hi: (p) => `आज का वह समय निकल चुका है। कृपया कोई और समय या दिन चुनें (${p.dates})।`,
    ta: (p) => `இன்றைய அந்த நேரம் முடிந்துவிட்டது. வேறு நேரம் அல்லது நாளைத் தேர்ந்தெடுங்கள் (${p.dates}).`,
  },
  reattempt_held: {
    en: (p) => `Thank you. I've asked our team to book ${p.date}, ${p.slot}. You'll get a confirmation here once it's done.`,
    hinglish: (p) => `Shukriya. Maine apni team se ${p.date}, ${p.slot} book karne ko kaha hai. Book hote hi aapko yahin confirmation mil jayega.`,
    hi: (p) => `धन्यवाद। मैंने अपनी टीम से ${p.date}, ${p.slot} बुक करने को कहा है। बुक होते ही आपको यहीं पुष्टि मिल जाएगी।`,
    ta: (p) => `நன்றி. ${p.date}, ${p.slot} பதிவு செய்ய எங்கள் குழுவிடம் கேட்டுள்ளேன். பதிவானதும் இங்கேயே உறுதிப்படுத்தல் வரும்.`,
  },
  confirm_reattempt: {
    en: (p) => `To confirm: we'll attempt delivery on ${p.date}, ${p.slot}. Is that correct? (yes/no)`,
    hinglish: (p) => `Confirm karne ke liye: hum ${p.date}, ${p.slot} ko delivery try karenge. Kya ye sahi hai? (haan/nahi)`,
    hi: (p) => `पुष्टि के लिए: हम ${p.date}, ${p.slot} को डिलीवरी का प्रयास करेंगे। क्या यह सही है? (हाँ/नहीं)`,
    ta: (p) => `உறுதிப்படுத்த: ${p.date}, ${p.slot} டெலிவரி முயற்சி செய்வோம். சரியா? (ஆம்/இல்லை)`,
  },
  reattempt_done: {
    en: (p) => `Done! Your delivery attempt is booked for ${p.date}, ${p.slot}. Please keep your phone on. Thank you!`,
    hinglish: (p) => `Ho gaya! Aapka delivery attempt ${p.date}, ${p.slot} ke liye book ho gaya hai. Kripya phone on rakhein. Dhanyavaad!`,
    hi: (p) => `हो गया! आपकी डिलीवरी का प्रयास ${p.date}, ${p.slot} के लिए बुक हो गया है। कृपया फ़ोन चालू रखें। धन्यवाद!`,
    ta: (p) => `முடிந்தது! உங்கள் டெலிவரி முயற்சி ${p.date}, ${p.slot} க்கு பதிவு செய்யப்பட்டது. தயவுசெய்து போனை ஆன் செய்து வையுங்கள். நன்றி!`,
  },

  // ---- address -------------------------------------------------------------
  ask_address: {
    en: (p) => `Thanks. To fix your address I still need: ${p.missing}. Please send it.`,
    hinglish: (p) => `Shukriya. Address theek karne ke liye mujhe abhi ye chahiye: ${p.missing}. Kripya bhejiye.`,
    hi: (p) => `धन्यवाद। पता ठीक करने के लिए मुझे अभी यह चाहिए: ${p.missing}। कृपया भेजें।`,
    ta: (p) => `நன்றி. முகவரியைச் சரிசெய்ய இன்னும் தேவை: ${p.missing}. தயவுசெய்து அனுப்புங்கள்.`,
  },
  pincode_invalid: {
    en: () => `That pincode doesn't look right. Please send the correct 6-digit pincode.`,
    hinglish: () => `Ye pincode sahi nahi lag raha. Kripya sahi 6 digit ka pincode bhejiye.`,
    hi: () => `यह पिनकोड सही नहीं लग रहा। कृपया सही 6 अंकों का पिनकोड भेजें।`,
    ta: () => `இந்த பின்கோடு சரியாகத் தெரியவில்லை. சரியான 6 இலக்க பின்கோடை அனுப்புங்கள்.`,
  },
  pincode_unserviceable: {
    en: (p) => `Sorry, we're not able to deliver to pincode ${p.pincode} at the moment. I'll ask our support team to look into it.`,
    hinglish: (p) => `Maaf kijiye, abhi pincode ${p.pincode} par hum delivery nahi kar paa rahe. Main apni support team se ise dekhne ko kehta hoon.`,
    hi: (p) => `क्षमा करें, अभी पिनकोड ${p.pincode} पर हम डिलीवरी नहीं कर पा रहे हैं। मैं हमारी सपोर्ट टीम से इसे देखने के लिए कहता हूँ।`,
    ta: (p) => `மன்னிக்கவும், தற்போது பின்கோடு ${p.pincode} க்கு டெலிவரி செய்ய முடியவில்லை. எங்கள் சப்போர்ட் குழுவிடம் இதைப் பார்க்கச் சொல்கிறேன்.`,
  },
  pincode_unserviceable_retry: {
    en: (p) => `Sorry, we don't deliver to pincode ${p.pincode} yet. If the pincode has a typo, please send the correct one, or send another address near you where someone can take the parcel.`,
    hinglish: (p) => `Maaf kijiye, pincode ${p.pincode} par abhi hum delivery nahi karte. Agar pincode mein galti hai to sahi pincode bhejiye, ya paas ka koi aur address bhejiye jahan koi parcel le sake.`,
    hi: (p) => `क्षमा करें, पिनकोड ${p.pincode} पर अभी हम डिलीवरी नहीं करते। अगर पिनकोड में गलती है तो सही पिनकोड भेजें, या पास का कोई और पता भेजें जहाँ कोई पार्सल ले सके।`,
    ta: (p) => `மன்னிக்கவும், பின்கோடு ${p.pincode} க்கு இப்போது டெலிவரி இல்லை. பின்கோடில் தவறு இருந்தால் சரியானதை அனுப்புங்கள், அல்லது பார்சலை வாங்கக்கூடிய அருகிலுள்ள வேறு முகவரியை அனுப்புங்கள்.`,
  },
  confirm_address: {
    en: (p) => `Please confirm your address: ${p.line1}, near ${p.landmark}, pincode ${p.pincode}. Is that correct? (yes/no)`,
    hinglish: (p) => `Kripya apna address confirm karein: ${p.line1}, ${p.landmark} ke paas, pincode ${p.pincode}. Kya ye sahi hai? (haan/nahi)`,
    hi: (p) => `कृपया अपना पता पुष्ट करें: ${p.line1}, ${p.landmark} के पास, पिनकोड ${p.pincode}। क्या यह सही है? (हाँ/नहीं)`,
    ta: (p) => `உங்கள் முகவரியை உறுதிப்படுத்துங்கள்: ${p.line1}, ${p.landmark} அருகில், பின்கோடு ${p.pincode}. சரியா? (ஆம்/இல்லை)`,
  },
  address_done: {
    en: (p) => `Thank you! Your address is updated: ${p.line1}, near ${p.landmark}, ${p.pincode}. We've passed it to the courier.`,
    hinglish: (p) => `Shukriya! Aapka address update ho gaya: ${p.line1}, ${p.landmark} ke paas, ${p.pincode}. Humne courier ko bhej diya hai.`,
    hi: (p) => `धन्यवाद! आपका पता अपडेट हो गया: ${p.line1}, ${p.landmark} के पास, ${p.pincode}। हमने कूरियर को भेज दिया है।`,
    ta: (p) => `நன்றி! உங்கள் முகவரி புதுப்பிக்கப்பட்டது: ${p.line1}, ${p.landmark} அருகில், ${p.pincode}. கூரியருக்கு அனுப்பிவிட்டோம்.`,
  },

  // ---- payment and return ---------------------------------------------------
  confirm_prepaid: {
    en: () => `I'll switch this order to online (prepaid) payment and you'll get a payment link. Shall I go ahead? (yes/no)`,
    hinglish: () => `Main is order ko online (prepaid) payment par kar dunga aur aapko payment link milega. Kya aage badhun? (haan/nahi)`,
    hi: () => `मैं इस ऑर्डर को ऑनलाइन (प्रीपेड) भुगतान पर कर दूँगा और आपको पेमेंट लिंक मिलेगा। क्या आगे बढ़ूँ? (हाँ/नहीं)`,
    ta: () => `இந்த ஆர்டரை ஆன்லைன் (ப்ரீபெய்ட்) பேமெண்டாக மாற்றுகிறேன், உங்களுக்கு பேமெண்ட் லிங்க் வரும். தொடரலாமா? (ஆம்/இல்லை)`,
  },
  prepaid_done: {
    en: (p) => `Done. Your order is now set to online payment.${p.link ? ` Pay here: ${p.link}` : " You'll receive the payment link shortly."}`,
    hinglish: (p) => `Ho gaya. Aapka order ab online payment par hai.${p.link ? ` Yahan pay karein: ${p.link}` : " Payment link aapko jaldi mil jayega."}`,
    hi: (p) => `हो गया। आपका ऑर्डर अब ऑनलाइन भुगतान पर है।${p.link ? ` यहाँ भुगतान करें: ${p.link}` : " पेमेंट लिंक आपको जल्द मिल जाएगा।"}`,
    ta: (p) => `முடிந்தது. உங்கள் ஆர்டர் இப்போது ஆன்லைன் பேமெண்டாக மாற்றப்பட்டது.${p.link ? ` இங்கே செலுத்துங்கள்: ${p.link}` : " பேமெண்ட் லிங்க் விரைவில் வரும்."}`,
  },
  confirm_rto: {
    en: () => `To confirm: you don't want this order, and it should go back to the seller. Is that right? (yes/no)`,
    hinglish: () => `Confirm karne ke liye: aapko ye order nahi chahiye aur ise seller ko wapas bhej dein. Kya ye sahi hai? (haan/nahi)`,
    hi: () => `पुष्टि के लिए: आपको यह ऑर्डर नहीं चाहिए और इसे विक्रेता को वापस भेज दिया जाए। क्या यह सही है? (हाँ/नहीं)`,
    ta: () => `உறுதிப்படுத்த: உங்களுக்கு இந்த ஆர்டர் வேண்டாம், விற்பனையாளருக்குத் திருப்பி அனுப்ப வேண்டும். சரியா? (ஆம்/இல்லை)`,
  },
  rto_done: {
    en: () => `Understood. We've marked the order to be returned. Sorry for the trouble.`,
    hinglish: () => `Samajh gaya. Humne order ko wapas bhejne ke liye mark kar diya hai. Takleef ke liye maaf kijiye.`,
    hi: () => `समझ गया। हमने ऑर्डर को वापस भेजने के लिए मार्क कर दिया है। असुविधा के लिए क्षमा करें।`,
    ta: () => `புரிந்தது. ஆர்டரைத் திருப்பி அனுப்ப குறித்துவிட்டோம். சிரமத்திற்கு மன்னிக்கவும்.`,
  },
  ask_change: {
    en: () => `No problem. What would you like to change?`,
    hinglish: () => `Koi baat nahi. Aap kya badalna chahte hain?`,
    hi: () => `कोई बात नहीं। आप क्या बदलना चाहते हैं?`,
    ta: () => `பரவாயில்லை. என்ன மாற்ற வேண்டும்?`,
  },

  // ---- conversation control -------------------------------------------------
  optout_done: {
    en: () => `You're unsubscribed and won't receive any more messages from us. Take care.`,
    hinglish: () => `Aapko unsubscribe kar diya gaya hai, ab aapko hamare messages nahi aayenge. Apna khayal rakhein.`,
    hi: () => `आपको अनसब्सक्राइब कर दिया गया है, अब आपको हमारे संदेश नहीं मिलेंगे। अपना ध्यान रखें।`,
    ta: () => `நீங்கள் சந்தாவிலிருந்து நீக்கப்பட்டீர்கள், இனி எங்கள் செய்திகள் வராது. கவனமாக இருங்கள்.`,
  },
  redirect: {
    en: (p) => `I'm an automated assistant and can only help with your delivery here. ${p.reprompt}`,
    hinglish: (p) => `Main ek automated assistant hoon aur yahan sirf aapki delivery mein madad kar sakta hoon. ${p.reprompt}`,
    hi: (p) => `मैं एक ऑटोमेटेड असिस्टेंट हूँ और यहाँ केवल आपकी डिलीवरी में मदद कर सकता हूँ। ${p.reprompt}`,
    ta: (p) => `நான் ஒரு தானியங்கி உதவியாளர், இங்கே உங்கள் டெலிவரி தொடர்பாக மட்டுமே உதவ முடியும். ${p.reprompt}`,
  },
  answer_who: {
    en: (p) => `This is ${p.brand}'s delivery support, an automated assistant, about the order our courier couldn't deliver. We will never ask you for an OTP, PIN or card number.`,
    hinglish: (p) => `Main ${p.brand} delivery support ka automated assistant hoon. Aapka ek order deliver nahi ho paya, ye baat usi ke baare mein hai. Hum aapse kabhi OTP, PIN ya card number nahi maangenge.`,
    hi: (p) => `मैं ${p.brand} डिलीवरी सपोर्ट का ऑटोमेटेड असिस्टेंट हूँ। आपका एक ऑर्डर डिलीवर नहीं हो पाया, यह बात उसी के बारे में है। हम आपसे कभी OTP, PIN या कार्ड नंबर नहीं माँगेंगे।`,
    ta: (p) => `நான் ${p.brand} டெலிவரி சப்போர்ட்டின் தானியங்கி உதவியாளர். டெலிவரி செய்ய முடியாமல் போன உங்கள் ஆர்டர் பற்றிப் பேசுகிறேன். OTP, PIN அல்லது கார்டு எண்ணை நாங்கள் ஒருபோதும் கேட்க மாட்டோம்.`,
  },
  answer_amount: {
    en: (p) => `The amount to pay on delivery is ₹${p.amount}.`,
    hinglish: (p) => `Delivery par aapko ₹${p.amount} dene hain.`,
    hi: (p) => `डिलीवरी पर आपको ₹${p.amount} देने हैं।`,
    ta: (p) => `டெலிவரியின் போது ₹${p.amount} செலுத்த வேண்டும்.`,
  },
  no_promise: {
    en: (p) => `I'm sorry, I can't change the price or payment terms of this order. What I can do is arrange a new delivery attempt or a return of the order. ${p.reprompt}`,
    hinglish: (p) => `Maaf kijiye, main is order ki price ya payment terms nahi badal sakta. Main naya delivery attempt ya order ki wapsi arrange kar sakta hoon. ${p.reprompt}`,
    hi: (p) => `क्षमा करें, मैं इस ऑर्डर की कीमत या भुगतान की शर्तें नहीं बदल सकता। मैं नई डिलीवरी का प्रयास या ऑर्डर की वापसी की व्यवस्था कर सकता हूँ। ${p.reprompt}`,
    ta: (p) => `மன்னிக்கவும், இந்த ஆர்டரின் விலை அல்லது பணம் செலுத்தும் விதிமுறைகளை என்னால் மாற்ற முடியாது. புதிய டெலிவரி முயற்சி அல்லது ஆர்டரைத் திருப்பி அனுப்ப ஏற்பாடு செய்ய முடியும். ${p.reprompt}`,
  },
  no_promise_no_return: {
    en: (p) => `I'm sorry, I can't change the price or payment terms of this order. What I can do is arrange a new delivery attempt. ${p.reprompt}`,
    hinglish: (p) => `Maaf kijiye, main is order ki price ya payment terms nahi badal sakta. Main naya delivery attempt arrange kar sakta hoon. ${p.reprompt}`,
    hi: (p) => `क्षमा करें, मैं इस ऑर्डर की कीमत या भुगतान की शर्तें नहीं बदल सकता। मैं नई डिलीवरी के प्रयास की व्यवस्था कर सकता हूँ। ${p.reprompt}`,
    ta: (p) => `மன்னிக்கவும், இந்த ஆர்டரின் விலை அல்லது பணம் செலுத்தும் விதிமுறைகளை என்னால் மாற்ற முடியாது. புதிய டெலிவரி முயற்சிக்கு ஏற்பாடு செய்ய முடியும். ${p.reprompt}`,
  },
  abuse_close: {
    en: () => `I'm sorry for the trouble. I'll stop here, and our support team will get in touch with you. Take care.`,
    hinglish: () => `Takleef ke liye maaf kijiye. Main yahin rukta hoon, hamari support team aapse sampark karegi. Apna khayal rakhein.`,
    hi: () => `असुविधा के लिए क्षमा करें। मैं यहीं रुकता हूँ, हमारी सपोर्ट टीम आपसे संपर्क करेगी। अपना ध्यान रखें।`,
    ta: () => `சிரமத்திற்கு மன்னிக்கவும். நான் இங்கே நிறுத்துகிறேன், எங்கள் சப்போர்ட் குழு உங்களைத் தொடர்பு கொள்ளும். கவனமாக இருங்கள்.`,
  },
  handoff_ack: {
    en: () => `Sure, I'm passing you to our support team, who will follow up with you.`,
    hinglish: () => `Zaroor, main aapko hamari support team ko de raha hoon, woh aapse sampark karenge.`,
    hi: () => `ज़रूर, मैं आपको हमारी सपोर्ट टीम को दे रहा हूँ, वे आपसे संपर्क करेंगे।`,
    ta: () => `சரி, உங்களை எங்கள் சப்போர்ட் குழுவிடம் இணைக்கிறேன், அவர்கள் உங்களைத் தொடர்பு கொள்வார்கள்.`,
  },
  write_failed: {
    en: () => `Thanks. I couldn't complete this just now, so I've passed it to our support team to finish for you.`,
    hinglish: () => `Shukriya. Main ise abhi poora nahi kar paya, isliye support team ko de diya hai, woh ise poora karenge.`,
    hi: () => `धन्यवाद। मैं इसे अभी पूरा नहीं कर पाया, इसलिए सपोर्ट टीम को दे दिया है, वे इसे पूरा करेंगे।`,
    ta: () => `நன்றி. இதை இப்போது முடிக்க முடியவில்லை, அதனால் எங்கள் சப்போர்ட் குழுவிடம் ஒப்படைத்துள்ளேன், அவர்கள் முடித்துத் தருவார்கள்.`,
  },
  clarify: {
    en: (p) => `Sorry, I didn't quite get that. ${p.reprompt}`,
    hinglish: (p) => `Maaf kijiye, main samajh nahi paya. ${p.reprompt}`,
    hi: (p) => `क्षमा करें, मैं समझ नहीं पाया। ${p.reprompt}`,
    ta: (p) => `மன்னிக்கவும், எனக்குப் புரியவில்லை. ${p.reprompt}`,
  },
  already_done: {
    en: () => `Your request is already in place. If you need anything else about this delivery, just let me know.`,
    hinglish: () => `Aapka request ho chuka hai. Is delivery ke baare mein kuch aur chahiye to bata dein.`,
    hi: () => `आपका अनुरोध पूरा हो चुका है। इस डिलीवरी के बारे में कुछ और चाहिए तो बताएँ।`,
    ta: () => `உங்கள் கோரிக்கை ஏற்கெனவே முடிந்துவிட்டது. இந்த டெலிவரி பற்றி வேறு ஏதேனும் வேண்டுமானால் சொல்லுங்கள்.`,
  },
  reminder: {
    en: (p) => `Hi ${p.name}, a quick reminder about your ${p.brand} delivery. ${p.reprompt} ${STOP.en}`,
    hinglish: (p) => `Hi ${p.name}, aapki ${p.brand} delivery ke baare mein ek reminder. ${p.reprompt} ${STOP.hinglish}`,
    hi: (p) => `नमस्ते ${p.name}, आपकी ${p.brand} डिलीवरी के बारे में एक याद दिलाना। ${p.reprompt} ${STOP.hi}`,
    ta: (p) => `வணக்கம் ${p.name}, உங்கள் ${p.brand} டெலிவரி பற்றிய நினைவூட்டல். ${p.reprompt} ${STOP.ta}`,
  },

  // short re-asks, reused inside redirect / clarify / reminder
  reprompt_schedule: {
    en: (p) => `Please tell me a day (${p.dates}) and a time: morning, afternoon or evening.`,
    hinglish: (p) => `Kripya din (${p.dates}) aur time batayein: subah, dopahar ya shaam.`,
    hi: (p) => `कृपया दिन (${p.dates}) और समय बताएँ: सुबह, दोपहर या शाम।`,
    ta: (p) => `நாள் (${p.dates}) மற்றும் நேரம் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை.`,
  },
  reprompt_address: {
    en: () => `Please send your full address with house/flat number, a nearby landmark and the 6-digit pincode.`,
    hinglish: () => `Kripya ghar/flat number ke saath poora address, paas ka landmark aur 6 digit pincode bhejiye.`,
    hi: () => `कृपया मकान/फ्लैट नंबर के साथ पूरा पता, पास का लैंडमार्क और 6 अंकों का पिनकोड भेजें।`,
    ta: () => `வீடு/ஃப்ளாட் எண்ணுடன் முழு முகவரி, அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடை அனுப்புங்கள்.`,
  },
  reprompt_refused: {
    en: (p) => `Would you like a new delivery attempt (tell me a day from ${p.dates} and a time) or a return?`,
    hinglish: (p) => `Kya aapko naya delivery attempt chahiye (${p.dates} mein se din aur time batayein) ya wapsi?`,
    hi: (p) => `क्या आप नई डिलीवरी चाहते हैं (${p.dates} में से दिन और समय बताएँ) या वापसी?`,
    ta: (p) => `புதிய டெலிவரி முயற்சி வேண்டுமா (${p.dates} இல் ஒரு நாள், நேரம் சொல்லுங்கள்) அல்லது திருப்பி அனுப்பவா?`,
  },
  reprompt_cod: {
    en: (p) => `Would you like to pay online, or pick a day (${p.dates}) and time to pay cash?`,
    hinglish: (p) => `Kya aap online pay karna chahenge, ya din (${p.dates}) aur time chunkar cash dena chahenge?`,
    hi: (p) => `क्या आप ऑनलाइन भुगतान करना चाहेंगे, या दिन (${p.dates}) और समय चुनकर नकद देना चाहेंगे?`,
    ta: (p) => `ஆன்லைனில் செலுத்த விரும்புகிறீர்களா, அல்லது நாள் (${p.dates}) மற்றும் நேரம் தேர்ந்தெடுத்து பணமாகச் செலுத்த விரும்புகிறீர்களா?`,
  },

  // ---- on a phone call -----------------------------------------------------
  call_open: {
    en: (p) => `Hello ${p.name}. I'm an automated assistant calling from ${p.brand} delivery support. We couldn't deliver your order. ${p.reprompt}`,
    hinglish: (p) => `Namaste ${p.name}. Main ek automated assistant hoon, ${p.brand} delivery support se. Aapka order deliver nahi ho paya. ${p.reprompt}`,
    hi: (p) => `नमस्ते ${p.name}। मैं एक ऑटोमेटेड असिस्टेंट हूँ, ${p.brand} डिलीवरी सपोर्ट से। आपका ऑर्डर डिलीवर नहीं हो पाया। ${p.reprompt}`,
    ta: (p) => `வணக்கம் ${p.name}. நான் ${p.brand} டெலிவரி சப்போர்ட்டின் தானியங்கி உதவியாளர். உங்கள் ஆர்டரை டெலிவரி செய்ய முடியவில்லை. ${p.reprompt}`,
  },
  call_again: {
    en: (p) => `Sure, let's speak in English. ${p.reprompt}`,
    hinglish: (p) => `Theek hai, Hindi mein baat karte hain. ${p.reprompt}`,
    hi: (p) => `ठीक है, हिंदी में बात करते हैं। ${p.reprompt}`,
    ta: (p) => `சரி, தமிழில் பேசலாம். ${p.reprompt}`,
  },
  call_hello: {
    en: (p) => `Hello, yes, I can hear you. ${p.reprompt}`,
    hinglish: (p) => `Haan ji, aapki awaaz aa rahi hai. ${p.reprompt}`,
    hi: (p) => `हाँ जी, आपकी आवाज़ आ रही है। ${p.reprompt}`,
    ta: (p) => `வணக்கம், உங்கள் குரல் கேட்கிறது. ${p.reprompt}`,
  },
  call_wait: {
    en: () => `One moment, please.`,
    hinglish: () => `Ek second dijiye.`,
    hi: () => `एक सेकंड दीजिए।`,
    ta: () => `ஒரு நிமிடம் இருங்கள்.`,
  },
  call_repeat: {
    en: () => `Sorry, I couldn't hear that clearly. Could you say it again?`,
    hinglish: () => `Maaf kijiye, awaaz saaf nahi aayi. Kripya dobara boliye.`,
    hi: () => `क्षमा करें, आवाज़ साफ़ नहीं आई। कृपया दोबारा बोलिए।`,
    ta: () => `மன்னிக்கவும், சரியாகக் கேட்கவில்லை. மீண்டும் சொல்லுங்கள்.`,
  },
  call_still_there: {
    en: (p) => `Are you still there? ${p.reprompt}`,
    hinglish: (p) => `Kya aap line par hain? ${p.reprompt}`,
    hi: (p) => `क्या आप लाइन पर हैं? ${p.reprompt}`,
    ta: (p) => `லைனில் இருக்கிறீர்களா? ${p.reprompt}`,
  },
  call_no_input: {
    en: () => `I can't hear you, so I'll end the call here. You can reply in the chat at any time.`,
    hinglish: () => `Aapki awaaz nahi aa rahi, isliye call yahin khatam karte hain. Aap chat mein kabhi bhi jawab de sakte hain.`,
    hi: () => `आपकी आवाज़ नहीं आ रही, इसलिए कॉल यहीं समाप्त करते हैं। आप चैट में कभी भी जवाब दे सकते हैं।`,
    ta: () => `உங்கள் குரல் கேட்கவில்லை, அதனால் அழைப்பை முடிக்கிறேன். சாட்டில் எப்போது வேண்டுமானாலும் பதில் சொல்லலாம்.`,
  },
  call_time: {
    en: () => `We've run out of time on this call. Let's carry on in the chat.`,
    hinglish: () => `Is call ka samay poora ho gaya hai. Aage ki baat chat mein karte hain.`,
    hi: () => `इस कॉल का समय पूरा हो गया है। आगे की बात चैट में करते हैं।`,
    ta: () => `இந்த அழைப்பின் நேரம் முடிந்துவிட்டது. சாட்டில் தொடரலாம்.`,
  },
  call_human: {
    en: () => `Someone from our support team is looking after this now and will reply in your chat.`,
    hinglish: () => `Hamari support team ab ise dekh rahi hai aur aapko chat mein jawab degi.`,
    hi: () => `हमारी सपोर्ट टीम अब इसे देख रही है और आपको चैट में जवाब देगी।`,
    ta: () => `எங்கள் சப்போர்ட் குழு இதைப் பார்த்துக்கொள்கிறது, சாட்டில் பதில் தருவார்கள்.`,
  },
  call_trouble: {
    en: () => `Sorry, there is a problem on the line. Let's carry on in the chat.`,
    hinglish: () => `Maaf kijiye, line mein kuch dikkat hai. Aage ki baat chat mein karte hain.`,
    hi: () => `क्षमा करें, लाइन में कुछ दिक्कत है। आगे की बात चैट में करते हैं।`,
    ta: () => `மன்னிக்கவும், லைனில் பிரச்சனை உள்ளது. சாட்டில் தொடரலாம்.`,
  },
} satisfies Record<string, Tpl>;

export type TplKey = keyof typeof T;

/** Lines a brand's tone rewords. Same facts, same promises (none), different manner. */
const TONED: Partial<Record<Tone, Partial<Record<TplKey, Tpl>>>> = {
  warm: {
    reattempt_done: {
      en: (p) => `All set! 🎉 We'll try again on ${p.date}, ${p.slot}. Keep your phone close by. Thanks!`,
      hinglish: (p) => `Ho gaya! 🎉 Hum ${p.date}, ${p.slot} ko phir try karenge. Phone paas rakhiyega. Thank you!`,
      hi: (p) => `हो गया! 🎉 हम ${p.date}, ${p.slot} को फिर से कोशिश करेंगे। फ़ोन पास रखिएगा। शुक्रिया!`,
      ta: (p) => `சூப்பர்! 🎉 ${p.date}, ${p.slot} மீண்டும் முயற்சி செய்வோம். போனை அருகில் வையுங்கள். நன்றி!`,
    },
    address_done: {
      en: (p) => `Got it, thanks! 📍 Your address is now ${p.line1}, near ${p.landmark}, ${p.pincode}. The courier has it.`,
      hinglish: (p) => `Mil gaya, thanks! 📍 Aapka address ab hai: ${p.line1}, ${p.landmark} ke paas, ${p.pincode}. Courier ko bhej diya hai.`,
      hi: (p) => `मिल गया, शुक्रिया! 📍 आपका पता अब है: ${p.line1}, ${p.landmark} के पास, ${p.pincode}। कूरियर को भेज दिया है।`,
      ta: (p) => `கிடைத்தது, நன்றி! 📍 உங்கள் முகவரி இப்போது: ${p.line1}, ${p.landmark} அருகில், ${p.pincode}. கூரியருக்கு அனுப்பிவிட்டோம்.`,
    },
    reminder: {
      en: (p) => `Hey ${p.name}, just a nudge about your ${p.brand} order 📦 ${p.reprompt} ${STOP.en}`,
      hinglish: (p) => `Hey ${p.name}, aapke ${p.brand} order ka ek chhota sa reminder 📦 ${p.reprompt} ${STOP.hinglish}`,
      hi: (p) => `हाय ${p.name}, आपके ${p.brand} ऑर्डर का एक छोटा सा रिमाइंडर 📦 ${p.reprompt} ${STOP.hi}`,
      ta: (p) => `ஹாய் ${p.name}, உங்கள் ${p.brand} ஆர்டர் பற்றி ஒரு சின்ன நினைவூட்டல் 📦 ${p.reprompt} ${STOP.ta}`,
    },
  },
  formal: {
    reattempt_done: {
      en: (p) => `Thank you. A delivery attempt has been booked for ${p.date}, ${p.slot}. Kindly keep your phone reachable.`,
      hinglish: (p) => `Dhanyavaad. ${p.date}, ${p.slot} ke liye delivery attempt book kar diya gaya hai. Kripya apna phone chaalu rakhein.`,
      hi: (p) => `धन्यवाद। ${p.date}, ${p.slot} के लिए डिलीवरी का प्रयास बुक कर दिया गया है। कृपया अपना फ़ोन चालू रखें।`,
      ta: (p) => `நன்றி. ${p.date}, ${p.slot} டெலிவரி முயற்சி பதிவு செய்யப்பட்டுள்ளது. தயவுசெய்து உங்கள் தொலைபேசியை இயக்கத்தில் வைத்திருங்கள்.`,
    },
    address_done: {
      en: (p) => `Thank you. Your address has been updated to ${p.line1}, near ${p.landmark}, ${p.pincode}, and shared with the courier.`,
      hinglish: (p) => `Dhanyavaad. Aapka address update kar diya gaya hai: ${p.line1}, ${p.landmark} ke paas, ${p.pincode}. Yeh courier ko bhej diya gaya hai.`,
      hi: (p) => `धन्यवाद। आपका पता अपडेट कर दिया गया है: ${p.line1}, ${p.landmark} के पास, ${p.pincode}। यह कूरियर को भेज दिया गया है।`,
      ta: (p) => `நன்றி. உங்கள் முகவரி ${p.line1}, ${p.landmark} அருகில், ${p.pincode} என புதுப்பிக்கப்பட்டு கூரியருக்கு அனுப்பப்பட்டுள்ளது.`,
    },
    reminder: {
      en: (p) => `Dear ${p.name}, this is a reminder about your ${p.brand} delivery. ${p.reprompt} ${STOP.en}`,
      hinglish: (p) => `Namaste ${p.name} ji, aapki ${p.brand} delivery ke vishay mein ek reminder. ${p.reprompt} ${STOP.hinglish}`,
      hi: (p) => `नमस्ते ${p.name} जी, आपकी ${p.brand} डिलीवरी के विषय में एक स्मरण संदेश। ${p.reprompt} ${STOP.hi}`,
      ta: (p) => `மதிப்பிற்குரிய ${p.name}, உங்கள் ${p.brand} டெலிவரி குறித்த நினைவூட்டல். ${p.reprompt} ${STOP.ta}`,
    },
  },
};

export function render(key: TplKey, lang: Lang, p: P = {}): string {
  return ((p.tone && TONED[p.tone]?.[key]) || T[key])[lang](p);
}

/** Two-language opener for customers whose language we don't know yet. */
export function bilingual(key: TplKey, langs: [Lang, Lang], p: P): string {
  return `${render(key, langs[0], p)}\n\n${render(key, langs[1], p)}`;
}
