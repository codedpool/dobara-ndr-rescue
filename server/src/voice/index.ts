import type { Lang } from "../agent/i18n.js";
import { overBudget } from "../agent/understand.js";
import { CartesiaTranscriber, OpenAiTranscriber, PairedTranscriber, type Transcriber } from "./stt.js";
import { CallVoice, CartesiaEngine, PhraseCache, RumikEngine, type Voice } from "./tts.js";

export interface VoiceKit {
  /** A fresh voice for one call, already connecting to its provider. */
  newVoice(lang: Lang): Voice;
  stt: Transcriber;
}

/** Listening needs Cartesia, so without that key there are no calls at all. */
export function createVoice(keys: { rumik?: string; cartesia?: string; openai?: string }): VoiceKit | null {
  if (!keys.cartesia) return null;
  const cache = new PhraseCache();
  const cartesia = new CartesiaEngine(keys.cartesia);
  return {
    stt: new PairedTranscriber(new CartesiaTranscriber(keys.cartesia), keys.openai ? new OpenAiTranscriber(keys.openai) : null, () => !overBudget()),
    newVoice(lang) {
      const rumik = keys.rumik ? new RumikEngine(keys.rumik) : undefined;
      if (lang !== "ta") rumik?.warm(lang);
      return new CallVoice({ rumik, cartesia }, cache);
    },
  };
}
