/** Works out, from 30 ms chunks of 16 kHz sound, when someone starts and stops talking. */
export const MIC_RATE = 16_000;
export const FRAME = 480;

const MIN_RMS = 180;
const RATIO = 3;
const MAX_FRAMES = Math.floor(24_000 / 30);
const PRE_ROLL = 8; // 240 ms before the first loud frame, so the first syllable is not clipped
const TAIL = 6;
const SURE_FRAMES = 4; // 120 ms of talk with our own speaker silent

export interface EndpointerOptions {
  /** Silence that ends a turn. */
  pauseMs?: number;
  /** Speech needed before we call it speech. */
  minSpeechMs?: number;
}

/**
 * What our own voice is doing in the room. "fading" is the moment after the speaker stops, while the last of it is
 * still in the air and in the sound card.
 */
export type Agent = "talking" | "fading" | "quiet";

/**
 * maybe: something loud while the agent talks, which may be the agent's own voice coming back through the microphone.
 * start: the customer is talking. utterance: they have finished; `sure` is false if all of it lay over the agent.
 */
export type Heard = { kind: "maybe" } | { kind: "start" } | { kind: "utterance"; pcm: Int16Array; sure: boolean };

export class Endpointer {
  private floor = 0;
  private recent: Int16Array[] = [];
  private turn: Int16Array[] = [];
  private quiet = 0;
  /** Loud frames of this turn heard under our own voice, and in the clear. Echo cannot outlive the speaker, so only the second kind proves a person. */
  private under = 0;
  private clear = 0;
  private suspected = false;
  private started = false;
  /** How loud our own voice comes back, learned from the second time it fools us. */
  private leak = 0;
  private fooled = 0;
  level = 0;

  constructor(private readonly o: EndpointerOptions = {}) {}

  feed(frame: Int16Array, agent: Agent = "quiet"): Heard[] {
    let sum = 0;
    for (const v of frame) sum += v * v;
    const rms = Math.sqrt(sum / frame.length);
    this.level = Math.min(1, rms / 4000);
    const over = agent !== "quiet";
    const speech = rms > Math.max(MIN_RMS * (over ? 3 : 1), this.floor * RATIO, over ? this.leak * 1.3 : 0);
    // faint echo is not room noise: while the agent talks the floor may only come down
    if (!speech) this.floor = this.floor === 0 ? rms : over ? Math.min(this.floor, 0.95 * this.floor + 0.05 * rms) : 0.95 * this.floor + 0.05 * rms;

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
    if (speech && !over && !this.clear && this.under && !this.suspected && this.quiet >= 5) {
      // a scrap of our voice, a gap, then someone else's: the answer starts here, not at the echo. Not when we stopped
      // to listen: whoever talks on through that has been talking all along ("Friday... in the morning")
      const lead = this.turn.slice(-PRE_ROLL);
      this.reset();
      this.turn = lead;
    }
    this.turn.push(frame);
    if (speech) {
      this.quiet = 0;
      if (over) this.under++;
      else this.clear++;
      if (!this.started && this.clear >= SURE_FRAMES) {
        this.started = true;
        out.push({ kind: "start" });
      } else if (!this.started && !this.suspected && this.under * 30 >= 240) {
        this.suspected = true;
        out.push({ kind: "maybe" });
      }
    } else this.quiet++;
    if (this.quiet * 30 >= (this.o.pauseMs ?? 750) || this.turn.length >= MAX_FRAMES) {
      const done = this.finish();
      if (done) out.push(done);
    }
    return out;
  }

  /** Someone has begun to talk in the clear but not for long enough to be sure. */
  get undecided(): boolean {
    return !this.started && this.clear > 0 && this.quiet < 5;
  }

  /**
   * The speaker went silent and the sound went with it, so it was our own voice. Once may be a customer's short "yes"
   * said over us; twice means the room echoes, and from then on only something louder than the echo is looked at.
   */
  itWasUs(): void {
    if (++this.fooled > 1) {
      const loud = this.turn.map((f) => Math.sqrt(f.reduce((n, v) => n + v * v, 0) / f.length)).sort((a, b) => a - b);
      this.leak = Math.max(this.leak, loud[Math.floor(loud.length * 0.9)] ?? 0);
    }
    this.reset();
  }

  reset(): void {
    this.recent = [];
    this.turn = [];
    this.under = this.clear = this.quiet = 0;
    this.suspected = this.started = false;
  }

  private finish(): Heard | null {
    const frames = this.turn.slice(0, this.turn.length - Math.max(0, this.quiet - TAIL));
    const sure = this.started;
    // whoever was told "start" is always told how it ended, however short it was
    const enough = sure || (this.under + this.clear) * 30 >= (this.o.minSpeechMs ?? 210);
    this.reset();
    if (!enough) return null;
    const pcm = new Int16Array(frames.reduce((n, f) => n + f.length, 0));
    let at = 0;
    for (const f of frames) {
      pcm.set(f, at);
      at += f.length;
    }
    return { kind: "utterance", pcm, sure };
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
