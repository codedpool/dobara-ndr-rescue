import type { Orchestrator, TurnResult } from "../agent/orchestrator.js";
import type { BrandPolicy } from "../agent/brand.js";
import { callPrompt } from "../agent/dialogue.js";
import { render, type Lang, type TplKey } from "../agent/i18n.js";
import { fastConfirm } from "../agent/understand.js";
import { logger } from "../lib/logger.js";
import type { CallRecord, ConversationRecord } from "../store/types.js";
import { callCostInr } from "./cost.js";
import { asksForLanguage, asksWho, isHello, looksInvented, looksLikeSpeech, normalizeHeard, sentences } from "./speech.js";
import { IN_RATE, type Transcriber } from "./stt.js";
import { OUT_RATE, type Voice } from "./tts.js";

/** What the browser is told during a call. Audio travels beside these as binary frames. */
export type CallEvent =
  | { type: "ready"; lang: Lang; brand: string; rate: number; maxSeconds: number }
  | { type: "say"; id: number; text: string; lang: Lang }
  | { type: "said"; id: number; audio: boolean }
  | { type: "heard"; text: string }
  | { type: "listening" }
  | { type: "thinking" }
  | { type: "ended"; reason: EndReason; outcome: string | null };

export type EndReason = "finished" | "hangup" | "no_input" | "time" | "human" | "failed";

export interface CallLimits {
  maxMs: number;
  /** Silence after we finish speaking before we ask "are you still there?". */
  noInputMs: number;
  /** A reply slower than this gets "one moment, please". */
  fillerMs: number;
  /** Something was said over us and lost: silence after which we ask them to say it again. */
  unsureMs: number;
  maxTurns: number;
}
export const CALL_LIMITS: CallLimits = { maxMs: 240_000, noInputMs: 12_000, fillerMs: 1_600, unsureMs: 3_500, maxTurns: 25 };
/** The browser sends what it has after 24 seconds of talking, so nothing is worth waiting for beyond that. */
const LONGEST_TURN_MS = 26_000;

export interface SessionDeps {
  policy?: BrandPolicy;
  orch: Pick<Orchestrator, "handleMessage" | "endCall" | "setLanguage" | "noteSpoken" | "noteSpend">;
  voice: Voice;
  stt: Transcriber;
  send(e: CallEvent): void;
  audio(pcm: Buffer): void;
  close(): void;
  limits?: Partial<CallLimits>;
  now?: () => Date;
}

/**
 * One live call. It only turns sound into text and text into sound: every decision, every reply and every write
 * goes through the same orchestrator as the chat, so a call cannot do or promise anything the chat could not.
 */
export class CallSession {
  private readonly lim: CallLimits;
  private work: Promise<void> = Promise.resolve();
  private waiting = 0;
  private speaking: AbortController | null = null;
  private playUntil = 0;
  private quiet: NodeJS.Timeout | null = null;
  private readonly hardStop: NodeJS.Timeout;
  private asked = 0;
  private unheard = 0;
  private hellos = 0;
  private cutShort = false;
  private turns = 0;
  private heardMs = 0;
  private sayId = 0;
  private over = false;
  private lang: Lang;

  constructor(private readonly d: SessionDeps, private conv: ConversationRecord, private readonly call: CallRecord) {
    this.lim = { ...CALL_LIMITS, ...d.limits };
    this.lang = conv.state.lang ?? "en";
    this.hardStop = setTimeout(() => void this.enqueue(() => this.goodbye("call_time", "time")), this.lim.maxMs);
  }

  start(): void {
    this.d.send({ type: "ready", lang: this.lang, brand: this.conv.brand, rate: OUT_RATE, maxSeconds: this.lim.maxMs / 1000 });
    void this.enqueue(async () => {
      const text = this.prompt("call_open");
      await this.d.orch.noteSpoken(this.conv.id, text);
      await this.say(text);
    });
  }

  // ---- from the browser --------------------------------------------------------------

  /** One finished utterance from the microphone. */
  onAudio(pcm: Buffer): void {
    if (this.over || pcm.length % 2) return;
    const cutShort = this.cutShort;
    this.cutShort = false;
    if (!looksLikeSpeech(pcm)) {
      // not a voice after all. If we stopped talking for it, they have only heard half of what we said
      if (this.waiting) return;
      return cutShort ? void this.enqueue(() => this.askAgain()) : this.listen();
    }
    if (this.waiting >= 2) return;
    this.cut();
    void this.enqueue(async () => {
      this.d.send({ type: "thinking" });
      this.heardMs += (pcm.length / 2 / IN_RATE) * 1000;
      let text = "";
      try {
        const heard = await this.d.stt.transcribe(pcm, this.lang, (t) => fastConfirm(t, this.conv.state) !== null);
        text = heard.text;
        if (heard.paid) await this.d.orch.noteSpend(this.conv.id, heard.paid);
      } catch (err) {
        logger.warn({ err: (err as Error).message, conversationId: this.conv.id }, "could not transcribe a turn");
      }
      if (looksInvented(text, this.lang)) return this.askAgain();
      this.unheard = 0;
      await this.turn(normalizeHeard(text));
    });
  }

  /** Typed or tapped during the call: for a noisy room, or a phone with no microphone permission. */
  onText(text: string): void {
    const t = text.trim().slice(0, 1000);
    if (this.over || !t || this.waiting >= 2) return;
    this.cut();
    void this.enqueue(() => this.turn(t));
  }

  /** The customer started talking, over us or after us. What they said follows when they have finished. */
  onBarge(): void {
    if (this.over) return;
    this.cutShort = this.playUntil > Date.now();
    this.cut();
    this.listen(LONGEST_TURN_MS);
  }

  /** They may have said something in the last moment of our line, too short to tell from our own echo. */
  onUnsure(): void {
    if (this.over || this.speaking || this.waiting) return;
    this.hush();
    this.quiet = setTimeout(() => void this.enqueue(() => this.askAgain()), Math.max(0, this.playUntil - Date.now()) + this.lim.unsureMs);
  }

  private cut(): void {
    this.speaking?.abort();
    this.playUntil = Date.now();
    this.hush();
  }

  onLanguage(lang: Lang): void {
    if (this.over) return;
    this.cut();
    void this.enqueue(() => this.switchTo(lang));
  }

  onHangup(): void {
    this.cut();
    void this.finish("hangup");
  }

  // ---- the conversation --------------------------------------------------------------

  private async askAgain(): Promise<void> {
    if (++this.unheard >= 3) return this.goodbye("call_trouble", "failed");
    return this.say(render("call_repeat", this.lang));
  }

  private async turn(text: string): Promise<void> {
    this.d.send({ type: "heard", text });
    this.asked = 0;
    // people open with "Hello?" and "Who is this?"; neither is an answer, and neither is a failure to understand
    const manners = asksWho(text) ? "call_open" : isHello(text) ? "call_hello" : null;
    if (manners && ++this.hellos <= 3) {
      const reply = this.prompt(manners);
      await this.d.orch.noteSpoken(this.conv.id, text, "customer");
      await this.d.orch.noteSpoken(this.conv.id, reply);
      return this.say(reply);
    }
    const wanted = asksForLanguage(text);
    if (wanted && wanted !== this.lang && !(wanted === "hi" && this.lang === "hinglish")) return this.switchTo(wanted);
    if (++this.turns > this.lim.maxTurns) return this.goodbye("call_time", "time");

    this.d.send({ type: "thinking" });
    const filler: { p?: Promise<void> } = {};
    const slow = setTimeout(() => { filler.p = this.say(render("call_wait", this.lang), false); }, this.lim.fillerMs);
    let r: TurnResult;
    try {
      r = await this.d.orch.handleMessage(this.conv.id, text, { channel: "voice" });
    } catch (err) {
      logger.error({ err, conversationId: this.conv.id }, "a call turn failed");
      clearTimeout(slow);
      return this.goodbye("call_trouble", "failed");
    }
    clearTimeout(slow);
    if (filler.p) await filler.p;
    this.conv = r.conversation;
    this.lang = r.conversation.state.lang ?? this.lang;
    for (const m of r.messages) await this.say(m, r.conversation.status === "active");
    if (r.conversation.mode === "human") return this.goodbye("call_human", "human");
    if (r.conversation.status !== "active") return this.finish("finished");
  }

  private async switchTo(lang: Lang): Promise<void> {
    this.conv = await this.d.orch.setLanguage(this.conv.id, lang);
    this.lang = this.conv.state.lang ?? lang; // the brand may not offer the one asked for
    const text = this.prompt("call_again");
    await this.d.orch.noteSpoken(this.conv.id, text);
    await this.say(text);
  }

  private prompt(key: Parameters<typeof callPrompt>[0]): string {
    return callPrompt(key, { ...this.conv.state, lang: this.lang }, this.d.now?.() ?? new Date(), this.d.policy);
  }

  /** Speaks sentence by sentence. The caption goes out first, so the words are there even if the sound is not. */
  private async say(text: string, listenAfter = true): Promise<void> {
    if (this.over) return;
    const id = ++this.sayId;
    const stop = (this.speaking = new AbortController());
    this.d.send({ type: "say", id, text, lang: this.lang });
    let sound = false;
    for (const s of sentences(text)) {
      if (stop.signal.aborted || this.over) break;
      const ok = await this.d.voice.say(s, this.lang, (pcm) => {
        if (stop.signal.aborted || this.over) return;
        this.playUntil = Math.max(this.playUntil, Date.now()) + (pcm.length / 2 / OUT_RATE) * 1000;
        this.d.audio(pcm);
      }, stop.signal);
      sound ||= ok;
    }
    if (this.over) return;
    this.d.send({ type: "said", id, audio: sound });
    if (this.speaking === stop) this.speaking = null;
    if (listenAfter && !stop.signal.aborted) {
      this.d.send({ type: "listening" });
      this.listen();
    }
  }

  /** Nobody has answered: ask once, then say goodbye. */
  private listen(ms = this.lim.noInputMs): void {
    this.hush();
    const wait = Math.max(0, this.playUntil - Date.now()) + ms;
    this.quiet = setTimeout(() => void this.enqueue(async () => {
      if (++this.asked >= 2) return this.goodbye("call_no_input", "no_input");
      await this.say(this.prompt("call_still_there"));
    }), wait);
  }

  private hush(): void {
    if (this.quiet) clearTimeout(this.quiet);
    this.quiet = null;
  }

  private async goodbye(key: TplKey, reason: EndReason): Promise<void> {
    await this.say(render(key, this.lang), false);
    await this.finish(reason);
  }

  private async finish(reason: EndReason): Promise<void> {
    if (this.over) return;
    this.over = true;
    this.hush();
    clearTimeout(this.hardStop);
    this.d.send({ type: "ended", reason, outcome: this.conv.state.outcome });
    this.d.voice.close();
    const chars = this.d.voice.chars;
    try {
      await this.d.orch.endCall(this.call.id, {
        status: reason === "failed" ? "failed" : "completed", endReason: reason, turns: this.turns, ttsChars: chars.rumik + chars.cartesia,
        sttSeconds: Math.round(this.heardMs / 1000), costInr: callCostInr({ ...chars, sttSeconds: this.heardMs / 1000 }),
      });
    } catch (err) {
      logger.error({ err, callId: this.call.id }, "could not record the end of a call");
    }
    // let the last words play out before the line drops
    setTimeout(() => this.d.close(), Math.min(15_000, Math.max(0, this.playUntil - Date.now()) + 1_000)).unref();
  }

  /** One thing at a time, in the order it happened. */
  private enqueue(fn: () => Promise<void>): Promise<void> {
    this.waiting++;
    this.work = this.work.then(async () => {
      try {
        if (!this.over) await fn();
      } catch (err) {
        logger.error({ err, conversationId: this.conv.id }, "call step failed");
        await this.finish("failed");
      } finally {
        this.waiting--;
      }
    });
    return this.work;
  }

  /** For tests: resolves when everything queued so far is done. */
  idle(): Promise<void> {
    return this.work;
  }
}
