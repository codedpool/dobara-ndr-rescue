/** Works out, from 30 ms chunks of 16 kHz sound, when someone starts and stops talking. */
export const MIC_RATE = 16_000;
export const FRAME = 480;

const MIN_RMS = 180;
const RATIO = 3;
const MAX_FRAMES = Math.floor(24_000 / 30);
const PRE_ROLL = 8; // 240 ms before the first loud frame, so the first syllable is not clipped
const TAIL = 6;

export interface EndpointerOptions {
  /** Silence that ends a turn. */
  pauseMs?: number;
  /** Speech needed before we call it speech. */
  minSpeechMs?: number;
}

export type Heard = { kind: "start" } | { kind: "utterance"; pcm: Int16Array };

export class Endpointer {
  private floor = 0;
  private recent: Int16Array[] = [];
  private turn: Int16Array[] = [];
  private loud = 0;
  private quiet = 0;
  private started = false;
  level = 0;

  constructor(private readonly o: EndpointerOptions = {}) {}

  /** `overAgent`: the agent is audible, so be harder to convince (its own voice may leak into the microphone). */
  feed(frame: Int16Array, overAgent = false): Heard[] {
    let sum = 0;
    for (const v of frame) sum += v * v;
    const rms = Math.sqrt(sum / frame.length);
    this.level = Math.min(1, rms / 4000);
    const speech = rms > Math.max(MIN_RMS * (overAgent ? 3 : 1), this.floor * RATIO);
    if (!speech) this.floor = this.floor === 0 ? rms : 0.95 * this.floor + 0.05 * rms;

    const out: Heard[] = [];
    if (!this.turn.length) {
      if (!speech) {
        this.recent.push(frame);
        if (this.recent.length > PRE_ROLL) this.recent.shift();
        return out;
      }
      this.turn = this.recent;
      this.recent = [];
    }
    this.turn.push(frame);
    if (speech) {
      this.loud++;
      this.quiet = 0;
      if (!this.started && this.loud * 30 >= (overAgent ? 240 : 120)) {
        this.started = true;
        out.push({ kind: "start" });
      }
    } else this.quiet++;
    if (this.quiet * 30 >= (this.o.pauseMs ?? 750) || this.turn.length >= MAX_FRAMES) {
      const done = this.finish();
      if (done) out.push(done);
    }
    return out;
  }

  reset(): void {
    this.recent = [];
    this.turn = [];
    this.loud = this.quiet = 0;
    this.started = false;
  }

  private finish(): Heard | null {
    const frames = this.turn.slice(0, this.turn.length - Math.max(0, this.quiet - TAIL));
    const enough = this.started && this.loud * 30 >= (this.o.minSpeechMs ?? 210);
    this.reset();
    if (!enough) return null;
    const pcm = new Int16Array(frames.reduce((n, f) => n + f.length, 0));
    let at = 0;
    for (const f of frames) {
      pcm.set(f, at);
      at += f.length;
    }
    return { kind: "utterance", pcm };
  }
}

/** Browser microphones run at 44.1 or 48 kHz; averaging each step down is enough for speech. */
export function downsample(input: Float32Array, from: number): Int16Array {
  const step = from / MIC_RATE;
  const out = new Int16Array(Math.floor(input.length / step));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * step);
    const b = Math.max(a + 1, Math.min(input.length, Math.floor((i + 1) * step)));
    let sum = 0;
    for (let k = a; k < b; k++) sum += input[k]!;
    out[i] = Math.max(-1, Math.min(1, sum / (b - a))) * 32767;
  }
  return out;
}
