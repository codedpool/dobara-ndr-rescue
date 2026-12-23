import type { Lang } from "../agent/i18n.js";
import { logger } from "../lib/logger.js";
import { toSpoken } from "./speech.js";

/** All audio we send is raw 16-bit mono PCM at this rate. */
export const OUT_RATE = 24_000;

export type OnAudio = (pcm: Buffer) => void;

/** One provider connection, used by one call at a time. */
export interface VoiceEngine {
  readonly name: "rumik" | "cartesia";
  speak(text: string, lang: Lang, onAudio: OnAudio, signal: AbortSignal): Promise<void>;
  close(): void;
}

const FIRST_AUDIO_MS = 2_500;
const STALL_MS = 6_000;

/** Chunks may split a sample in half; players need whole ones. */
export function wholeSamples(onAudio: OnAudio): OnAudio {
  let odd: Buffer | null = null;
  return (b) => {
    const all = odd ? Buffer.concat([odd, b]) : b;
    odd = all.length % 2 ? all.subarray(all.length - 1) : null;
    const even = odd ? all.subarray(0, all.length - 1) : all;
    if (even.length) onAudio(even);
  };
}

const RUMIK_LANG: Record<Lang, string> = { en: "english", hinglish: "hinglish", hi: "hindi", ta: "hinglish" };

interface Speaking {
  audio: OnAudio;
  got: boolean;
  ok(): void;
  fail(e: Error): void;
  beat(): void;
}

/**
 * Rumik Silk over one websocket kept open for the whole call: connecting costs about 250 ms once, after which the
 * first audio of a sentence arrives in under 300 ms.
 */
export class RumikEngine implements VoiceEngine {
  readonly name = "rumik" as const;
  private ws: WebSocket | null = null;
  private opening: Promise<WebSocket> | null = null;
  private now: Speaking | null = null;
  /** Set while a cancelled sentence may still send audio; resolves when the provider confirms it stopped. */
  private settling: { done: Promise<void>; end(): void } | null = null;
  private closed = false;

  constructor(private readonly key: string, private readonly base = "https://silk-api.rumik.ai") {}

  /** Connect ahead of the first sentence. */
  warm(lang: Lang): void {
    this.open(lang).catch(() => undefined);
  }

  private open(lang: Lang): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve(this.ws);
    return (this.opening ??= this.connect(lang).finally(() => (this.opening = null)));
  }

  private async connect(lang: Lang): Promise<WebSocket> {
    const r = await fetch(`${this.base}/v1/tts/ws-connect`, {
      method: "POST", signal: AbortSignal.timeout(3_000),
      headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "muga", language: RUMIK_LANG[lang], text: "Namaste." }),
    });
    if (!r.ok) throw new Error(`rumik connect: HTTP ${r.status}`);
    const s = (await r.json()) as { ws_url: string; token: string };
    const ws = new WebSocket(`${s.ws_url}?token=${encodeURIComponent(s.token)}`);
    ws.binaryType = "arraybuffer";
    await new Promise<void>((ok, fail) => {
      const t = setTimeout(() => fail(new Error("rumik connect: timed out")), 3_000);
      ws.onopen = () => { clearTimeout(t); ok(); };
      ws.onerror = () => { clearTimeout(t); fail(new Error("rumik connect: socket error")); };
    });
    ws.onmessage = (e) => this.receive(e.data as string | ArrayBuffer);
    ws.onclose = ws.onerror = () => {
      if (this.ws === ws) this.ws = null;
      this.settling?.end();
      this.now?.fail(new Error("rumik: connection lost"));
    };
    if (this.closed) ws.close();
    this.ws = ws;
    return ws;
  }

  private receive(data: string | ArrayBuffer): void {
    if (typeof data !== "string") {
      if (this.settling || !this.now) return; // leftovers of a sentence that was cut off
      this.now.got = true;
      this.now.beat();
      this.now.audio(Buffer.from(data));
      return;
    }
    let m: { type?: string; error?: unknown; code?: string };
    try {
      m = JSON.parse(data) as typeof m;
    } catch {
      return;
    }
    if (m.type === "done" || m.type === "cancelled") {
      if (this.settling) return this.settling.end();
      if (m.type === "cancelled") return; // we only ever cancel through speak(), so this one is late
      if (this.now?.got) this.now.ok();
      else this.now?.fail(new Error("rumik: finished without audio"));
    } else if (m.error || m.type === "timeout") {
      this.settling?.end();
      this.now?.fail(new Error(`rumik: ${m.code ?? m.type ?? "error"}`));
      if (m.type === "timeout") this.drop();
    }
  }

  async speak(text: string, lang: Lang, onAudio: OnAudio, signal: AbortSignal): Promise<void> {
    const ws = await this.open(lang);
    if (this.settling) await Promise.race([this.settling.done, new Promise<void>((r) => setTimeout(r, 500))]).then(() => this.settling?.end());
    if (signal.aborted) return;
    await new Promise<void>((resolve, reject) => {
      let timer = setTimeout(() => cur.fail(new Error("rumik: no audio in time")), FIRST_AUDIO_MS);
      const finish = (fn: () => void) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        if (this.now === cur) this.now = null;
        fn();
      };
      const cur: Speaking = {
        audio: wholeSamples(onAudio), got: false,
        ok: () => finish(resolve), fail: (e) => finish(() => { this.drop(); reject(e); }),
        beat: () => { clearTimeout(timer); timer = setTimeout(() => cur.fail(new Error("rumik: audio stalled")), STALL_MS); },
      };
      const stop = () => {
        let end!: () => void;
        const done = new Promise<void>((r) => (end = r));
        this.settling = { done, end: () => { this.settling = null; end(); } };
        try { ws.send(JSON.stringify({ type: "cancel" })); } catch { /* already closed */ }
        finish(resolve);
      };
      signal.addEventListener("abort", stop, { once: true });
      this.now = cur;
      ws.send(JSON.stringify({ text: `[neutral] ${toSpoken(text, lang, { quoteCodes: true })}` }));
    });
  }

  private drop(): void {
    const ws = this.ws;
    this.ws = null;
    this.settling?.end();
    try { ws?.close(); } catch { /* already closed */ }
  }

  close(): void {
    this.closed = true;
    this.drop();
  }
}

/** An Indian woman's voice that reads all four languages; clearest of the Tamil voices when transcribed back. */
const CARTESIA_VOICE = "96e6974d-57a9-4325-89c8-43f065f8bd95";
const CARTESIA_LANG: Record<Lang, string> = { en: "en", hinglish: "hi", hi: "hi", ta: "ta" };
export const CARTESIA_VERSION = "2026-08-14";

/** Cartesia Sonic over HTTP streaming: Tamil, and the understudy for the other languages. */
export class CartesiaEngine implements VoiceEngine {
  readonly name = "cartesia" as const;
  constructor(private readonly key: string, private readonly base = "https://api.cartesia.ai") {}

  async speak(text: string, lang: Lang, onAudio: OnAudio, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    const late = new AbortController();
    let timer = setTimeout(() => late.abort(new Error("cartesia: no audio in time")), FIRST_AUDIO_MS);
    try {
      const r = await fetch(`${this.base}/tts/bytes`, {
        method: "POST", signal: AbortSignal.any([signal, late.signal]),
        headers: { authorization: `Bearer ${this.key}`, "cartesia-version": CARTESIA_VERSION, "content-type": "application/json" },
        body: JSON.stringify({
          model_id: "sonic-3", transcript: toSpoken(text, lang), voice: { mode: "id", id: CARTESIA_VOICE }, language: CARTESIA_LANG[lang],
          output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: OUT_RATE },
        }),
      });
      if (!r.ok || !r.body) throw new Error(`cartesia speak: HTTP ${r.status}`);
      const emit = wholeSamples(onAudio);
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(timer);
        timer = setTimeout(() => late.abort(new Error("cartesia: audio stalled")), STALL_MS);
        emit(Buffer.from(chunk));
      }
    } catch (err) {
      if (signal.aborted) return;
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  close(): void {}
}

/** Finished phrases, shared by all calls: "Which time suits you?" is paid for once. */
export class PhraseCache {
  private readonly items = new Map<string, Buffer>();
  constructor(private readonly max = 40) {}
  get(k: string): Buffer | undefined {
    const v = this.items.get(k);
    if (v) {
      this.items.delete(k);
      this.items.set(k, v);
    }
    return v;
  }
  set(k: string, v: Buffer): void {
    this.items.set(k, v);
    if (this.items.size > this.max) this.items.delete(this.items.keys().next().value!);
  }
}

export interface Voice {
  /** Speaks one sentence. Resolves false when no engine could produce it (the caption still shows). */
  say(text: string, lang: Lang, onAudio: OnAudio, signal: AbortSignal): Promise<boolean>;
  readonly chars: { rumik: number; cartesia: number };
  close(): void;
}

/** Picks the engine for the language and falls back to the other one if it fails before any sound came out. */
export class CallVoice implements Voice {
  readonly chars = { rumik: 0, cartesia: 0 };
  constructor(private readonly engines: { rumik?: VoiceEngine; cartesia?: VoiceEngine }, private readonly cache: PhraseCache) {}

  async say(text: string, lang: Lang, onAudio: OnAudio, signal: AbortSignal): Promise<boolean> {
    const { rumik, cartesia } = this.engines;
    const order = (lang === "ta" ? [cartesia] : [rumik, cartesia]).filter((e): e is VoiceEngine => !!e);
    const key = `${lang}|${text}`;
    const hit = this.cache.get(key);
    if (hit) {
      onAudio(hit);
      return true;
    }
    for (const e of order) {
      const parts: Buffer[] = [];
      this.chars[e.name] += text.length;
      try {
        await e.speak(text, lang, (b) => { parts.push(b); onAudio(b); }, signal);
        if (!signal.aborted && parts.length) this.cache.set(key, Buffer.concat(parts));
        return true;
      } catch (err) {
        logger.warn({ err: (err as Error).message, engine: e.name }, "speech failed");
        if (parts.length) return true; // half a sentence was heard; starting it again would be worse
      }
    }
    return false;
  }

  close(): void {
    this.engines.rumik?.close();
    this.engines.cartesia?.close();
  }
}
