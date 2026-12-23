/**
 * One looping clock for a whole scene. Tracks are Web Animations, cut up so that each one runs only while its value
 * is changing: a figure that is standing still costs nothing. Setting one time pauses, resumes or jumps the lot.
 */
export type Key = [t: number, value: string, easing?: string];
type Prop = "transform" | "opacity";

const ms = (s: number) => Math.round(s * 1000);

export class Timeline {
  private readonly clock: Animation;
  private anims: Animation[] = [];

  constructor(private readonly root: HTMLElement, readonly length: number) {
    this.clock = new Animation(new KeyframeEffect(null, null, { duration: ms(length) }));
    this.clock.onfinish = () => { this.seek(0); this.play(); };
  }

  /** Animate `prop` on the elements named `name` (data-a). Times are seconds; the end values hold either side. */
  track(name: string, prop: Prop, keys: Key[]) {
    const els = this.root.querySelectorAll(`[data-a="${name}"]`);
    moves(keys).forEach((run, i) => {
      const from = ms(run[0]![0]);
      const lasts = Math.max(1, ms(run[run.length - 1]![0]) - from);
      const frames = run.map(([t, value, easing]) => ({ offset: Math.min(1, (ms(t) - from) / lasts), [prop]: value, easing: easing ?? "linear" }));
      if (frames.length === 1) frames.push({ ...frames[0]!, offset: 1 });
      els.forEach((el) => {
        const a = el.animate(frames, { delay: from, duration: lasts, fill: i === 0 ? "both" : "forwards" });
        a.pause();
        this.anims.push(a);
      });
    });
    return this;
  }

  get time() {
    const now = this.clock.currentTime;
    return typeof now === "number" ? now / 1000 : 0;
  }
  seek(t: number) {
    for (const a of [this.clock, ...this.anims]) a.currentTime = ms(t);
  }
  play() {
    // an animation that has already ended stays ended: play() would start it over
    const now = ms(this.time);
    for (const a of [this.clock, ...this.anims]) {
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
      if (now < end) a.play();
    }
  }
  pause() {
    const t = this.time;
    for (const a of [this.clock, ...this.anims]) a.pause();
    this.seek(t);
  }
  destroy() {
    this.clock.onfinish = null;
    for (const a of [this.clock, ...this.anims]) a.cancel();
    this.anims = [];
  }
}

/** Split keys into runs that actually move, dropping the stretches where nothing changes. */
function moves(keys: Key[]): Key[][] {
  const runs: Key[][] = [];
  let run: Key[] = [keys[0]!];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!, b = keys[i]!;
    if (a[1] === b[1] || a[2]?.startsWith("steps")) {
      runs.push(run);
      run = [b];
    } else run.push(b);
  }
  runs.push(run);
  return runs.filter((r, i) => i === 0 || r.length > 1 || r[0]![1] !== runs[i - 1]!.at(-1)![1]);
}

/** Back-and-forth between two values, e.g. a walk or a wag, ending at rest. */
export function swing(from: number, to: number, period: number, a: string, b: string, rest: string): Key[] {
  const keys: Key[] = [[from, rest, "ease-in-out"]];
  const n = Math.max(1, Math.round((to - from) / period));
  const step = (to - from) / n;
  for (let i = 0; i < n; i++) keys.push([from + step * (i + 0.5), i % 2 ? b : a, "ease-in-out"]);
  keys.push([to, rest]);
  return keys;
}
