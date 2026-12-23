import type { Lang } from "../agent/i18n.js";
import { logger } from "../lib/logger.js";
import { CARTESIA_VERSION } from "./tts.js";

/** Microphone audio arrives as 16-bit mono PCM at this rate. */
export const IN_RATE = 16_000;

export interface Heard {
  text: string;
  /** Set when a metered model was used; counts against the same cap as the language model. */
  paid?: { model: string; usd: number; ms: number };
}
export interface Transcriber {
  /** `settles` recognises an answer so plain ("yes", "no") that a rough transcript of it is enough. */
  transcribe(pcm: Buffer, lang: Lang, settles?: (text: string) => boolean): Promise<Heard>;
}

export function wav(pcm: Buffer, rate = IN_RATE): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const STT_LANG: Record<Lang, string> = { en: "en", hinglish: "hi", hi: "hi", ta: "ta" };

/** Fast (about 150 ms) and good at English, rough on Hindi and Tamil. */
export class CartesiaTranscriber {
  constructor(private readonly key: string, private readonly base = "https://api.cartesia.ai") {}

  async listen(pcm: Buffer, lang: Lang): Promise<string> {
    const body = wav(pcm);
    const once = async () => {
      const form = new FormData();
      form.append("model", "ink-whisper");
      form.append("language", STT_LANG[lang]);
      form.append("file", new Blob([new Uint8Array(body)], { type: "audio/wav" }), "turn.wav");
      const r = await fetch(`${this.base}/stt`, {
        method: "POST", body: form, signal: AbortSignal.timeout(6_000),
        headers: { authorization: `Bearer ${this.key}`, "cartesia-version": CARTESIA_VERSION },
      });
      if (!r.ok) throw new Error(`transcription: HTTP ${r.status}`);
      return ((await r.json()) as { text?: string }).text?.trim() ?? "";
    };
    // one retry: losing a sentence means asking a person to repeat themselves
    return once().catch(once);
  }
}

/** Tells the model what kind of talk this is. No example numbers or places: it would hear them in the noise. */
const HINT: Record<string, string> = {
  en: "Phone call about a courier delivery in India: day, time, address, landmark. Pincodes in 6 digits.",
  hi: "कूरियर डिलीवरी के बारे में फ़ोन पर बातचीत: दिन, समय, पता, लैंडमार्क। पिनकोड 6 अंकों में।",
  ta: "கூரியர் டெலிவரி பற்றிய தொலைபேசி உரையாடல்: நாள், நேரம், முகவரி. பின்கோடு 6 இலக்கங்களில்.",
};
const USD_PER_MINUTE = 0.006;

/** Accurate in all four languages, but 0.6 to 0.8 seconds. */
export class OpenAiTranscriber {
  static readonly model = "gpt-4o-transcribe";
  constructor(private readonly key: string, private readonly base = "https://api.openai.com/v1") {}

  async listen(pcm: Buffer, lang: Lang): Promise<Heard> {
    const started = Date.now();
    const form = new FormData();
    form.append("model", OpenAiTranscriber.model);
    form.append("language", STT_LANG[lang]);
    form.append("prompt", HINT[STT_LANG[lang]]!);
    form.append("file", new Blob([new Uint8Array(wav(pcm))], { type: "audio/wav" }), "turn.wav");
    const r = await fetch(`${this.base}/audio/transcriptions`, { method: "POST", body: form, signal: AbortSignal.timeout(3_500), headers: { authorization: `Bearer ${this.key}` } });
    if (!r.ok) throw new Error(`transcription: HTTP ${r.status}`);
    const text = ((await r.json()) as { text?: string }).text?.trim() ?? "";
    const usd = (pcm.length / 2 / IN_RATE / 60) * USD_PER_MINUTE;
    // given almost nothing to hear, the model reads its own instructions back
    const echo = Object.values(HINT).some((h) => text.includes(h.slice(0, 24)));
    return { text: echo ? "" : text, paid: { model: OpenAiTranscriber.model, usd, ms: Date.now() - started } };
  }
}

/**
 * Both listen at once. The fast transcript is used for English and for a plain yes or no; anything with a day, an
 * address or a number in Hindi or Tamil waits for the accurate one, with the fast one as the safety net.
 */
export class PairedTranscriber implements Transcriber {
  constructor(private readonly fast: Pick<CartesiaTranscriber, "listen">, private readonly accurate: Pick<OpenAiTranscriber, "listen"> | null, private readonly mayUsePaid: () => boolean = () => true) {}

  async transcribe(pcm: Buffer, lang: Lang, settles: (text: string) => boolean = () => false): Promise<Heard> {
    const fast = this.fast.listen(pcm, lang);
    if (lang === "en" || !this.accurate || !this.mayUsePaid()) return { text: await fast };
    const accurate = this.accurate.listen(pcm, lang).catch((err: unknown) => {
      logger.warn({ err: (err as Error).message }, "accurate transcription failed, using the fast one");
      return null;
    });
    const quick = await fast.catch(() => null);
    if (quick && settles(quick)) return { text: quick };
    const best = await accurate;
    if (best) return best;
    if (quick === null) throw new Error("neither transcriber answered");
    return { text: quick };
  }
}
