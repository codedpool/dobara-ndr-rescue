import { describe, expect, it } from "vitest";
import { downsample, Endpointer, FRAME, type Heard } from "../../client/src/lib/endpointer.js";

/** `ms` of sound: a tone at the given loudness over a little room noise. */
function sound(ms: number, amp: number): Int16Array[] {
  return Array.from({ length: Math.round(ms / 30) }, (_, n) =>
    Int16Array.from({ length: FRAME }, (_, i) => amp * Math.sin((n * FRAME + i) * 0.12) + ((i * 7919) % 41) - 20));
}
const feed = (e: Endpointer, frames: Int16Array[], over = false): Heard[] => frames.flatMap((f) => e.feed(f, over));
const kinds = (h: Heard[]) => h.map((x) => x.kind);

describe("knowing when someone has finished talking", () => {
  it("hands over one utterance after a pause, with the start of the first word kept", () => {
    const e = new Endpointer();
    const h = [...feed(e, sound(600, 0)), ...feed(e, sound(900, 5000)), ...feed(e, sound(900, 0))];
    expect(kinds(h)).toEqual(["start", "utterance"]);
    const u = h[1]!;
    const ms = u.kind === "utterance" ? u.pcm.length / 16 : 0;
    expect(ms).toBeGreaterThan(900 + 200); // the lead-in is there
    expect(ms).toBeLessThan(900 + 500); // the long silence is not
  });

  it("does not cut someone off at a short breath", () => {
    const e = new Endpointer();
    const h = [...feed(e, sound(300, 0)), ...feed(e, sound(600, 5000)), ...feed(e, sound(450, 0)), ...feed(e, sound(600, 5000)), ...feed(e, sound(900, 0))];
    expect(kinds(h)).toEqual(["start", "utterance"]);
  });

  it("ignores silence, a click, and steady background noise", () => {
    const e = new Endpointer();
    expect(feed(e, sound(3000, 0))).toEqual([]);
    expect(feed(e, [...sound(60, 8000), ...sound(900, 0)])).toEqual([]);
    const fan = new Endpointer();
    expect(feed(fan, sound(5000, 150))).toEqual([]);
  });

  it("needs a firmer voice to interrupt the agent than to answer it", () => {
    const leak = [...sound(300, 0), ...sound(600, 600), ...sound(900, 0)];
    expect(kinds(feed(new Endpointer(), leak))).toEqual(["start", "utterance"]);
    expect(feed(new Endpointer(), leak, true)).toEqual([]);
    expect(kinds(feed(new Endpointer(), [...sound(300, 0), ...sound(600, 6000), ...sound(900, 0)], true))).toEqual(["start", "utterance"]);
  });

  it("sends a very long turn on in pieces instead of holding it forever", () => {
    const h = feed(new Endpointer(), [...sound(300, 0), ...sound(26_000, 5000)]);
    expect(h.some((x) => x.kind === "utterance")).toBe(true);
  });
});

describe("downsample", () => {
  it("brings 48 kHz and 44.1 kHz to 16 kHz without clipping past the limits", () => {
    expect(downsample(new Float32Array(4800), 48_000)).toHaveLength(1600);
    expect(downsample(new Float32Array(4410), 44_100)).toHaveLength(1600);
    const loud = downsample(new Float32Array(480).fill(1.7), 48_000);
    expect(Math.max(...loud)).toBe(32767);
  });
});
