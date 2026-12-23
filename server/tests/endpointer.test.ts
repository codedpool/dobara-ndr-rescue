import { describe, expect, it } from "vitest";
import { downsample, Endpointer, FRAME, type Agent, type Heard } from "../../client/src/lib/endpointer.js";

/** `ms` of sound: a tone at the given loudness over a little room noise. */
function sound(ms: number, amp: number): Int16Array[] {
  return Array.from({ length: Math.round(ms / 30) }, (_, n) =>
    Int16Array.from({ length: FRAME }, (_, i) => amp * Math.sin((n * FRAME + i) * 0.12) + ((i * 7919) % 41) - 20));
}
const feed = (e: Endpointer, frames: Int16Array[], agent: Agent = "quiet"): Heard[] => frames.flatMap((f) => e.feed(f, agent));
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

  it("needs a firmer voice to be noticed over the agent than to answer it", () => {
    const leak = [...sound(300, 0), ...sound(600, 600), ...sound(900, 0)];
    expect(kinds(feed(new Endpointer(), leak))).toEqual(["start", "utterance"]);
    expect(feed(new Endpointer(), leak, "talking")).toEqual([]);
    expect(kinds(feed(new Endpointer(), [...sound(300, 0), ...sound(600, 6000), ...sound(900, 0)], "talking"))).toEqual(["maybe", "utterance"]);
  });

  it("sends a very long turn on in pieces instead of holding it forever", () => {
    const h = feed(new Endpointer(), [...sound(300, 0), ...sound(26_000, 5000)]);
    expect(h.some((x) => x.kind === "utterance")).toBe(true);
  });
});

describe("telling the customer from our own voice in the loudspeaker", () => {
  const talked = (h: Heard[]) => h.find((x) => x.kind === "utterance");

  it("sound that stops when the speaker stops was us, and is never handed over as an answer", () => {
    const e = new Endpointer();
    expect(kinds(feed(e, [...sound(300, 0), ...sound(270, 4000)], "talking"))).toEqual(["maybe"]);
    feed(e, sound(200, 2000), "fading");
    expect(feed(e, sound(400, 0))).toEqual([]);
    expect(e.undecided).toBe(false);
    e.itWasUs();
    expect(feed(e, sound(900, 0))).toEqual([]);
  });

  it("sound that goes on after the speaker stopped is a person, and their first words are kept", () => {
    const e = new Endpointer();
    expect(kinds(feed(e, [...sound(300, 0), ...sound(300, 4000)], "talking"))).toEqual(["maybe"]);
    feed(e, sound(210, 4000), "fading");
    const h = [...feed(e, sound(600, 4000)), ...feed(e, sound(900, 0))];
    expect(kinds(h)).toEqual(["start", "utterance"]);
    expect(talked(h)).toMatchObject({ sure: true });
    expect((talked(h) as { pcm: Int16Array }).pcm.length / 16).toBeGreaterThan(300 + 210 + 600);
  });

  it("keeps the first word of an interruption when a breath follows it", () => {
    const e = new Endpointer();
    expect(kinds(feed(e, [...sound(300, 0), ...sound(300, 4000)], "talking"))).toEqual(["maybe"]);
    feed(e, sound(210, 0), "fading");
    const h = [...feed(e, sound(90, 0)), ...feed(e, sound(600, 4000)), ...feed(e, sound(900, 0))];
    expect(kinds(h)).toEqual(["start", "utterance"]);
    expect((talked(h) as { pcm: Int16Array }).pcm.length / 16).toBeGreaterThan(300 + 210 + 90 + 600);
  });

  it("an answer right after our last word does not carry that word in front of it", () => {
    const e = new Endpointer();
    feed(e, [...sound(300, 0), ...sound(150, 4000)], "talking");
    feed(e, sound(210, 0), "fading");
    const h = [...feed(e, sound(90, 0)), ...feed(e, sound(600, 4000)), ...feed(e, sound(900, 0))];
    expect(kinds(h)).toEqual(["start", "utterance"]);
    expect((talked(h) as { pcm: Int16Array }).pcm.length / 16).toBeLessThan(600 + 450);
  });

  it("a quick word lost under our last one is reported, but not as an answer", () => {
    const e = new Endpointer();
    feed(e, [...sound(300, 0), ...sound(210, 4000)], "talking");
    expect(feed(e, sound(900, 0))).toMatchObject([{ kind: "utterance", sure: false }]);
  });

  it("in a room that echoes it stops falling for it, and a voice louder than the echo still gets through", () => {
    const e = new Endpointer();
    const fooled = () => {
      const h = feed(e, [...sound(300, 0), ...sound(300, 2000)], "talking");
      if (h.length) e.itWasUs();
      else feed(e, sound(900, 0), "talking");
      return h.length > 0;
    };
    expect([fooled(), fooled(), fooled(), fooled()]).toEqual([true, true, false, false]);
    expect(kinds(feed(e, sound(300, 6000), "talking"))).toEqual(["maybe"]);
    e.itWasUs();
    expect(kinds(feed(e, [...sound(300, 0), ...sound(600, 1200), ...sound(900, 0)]))).toEqual(["start", "utterance"]);
  });

  it("our echo does not raise the bar for a quiet customer", () => {
    const e = new Endpointer();
    feed(e, sound(300, 0));
    feed(e, sound(3000, 650), "talking");
    expect(kinds(feed(e, [...sound(600, 500), ...sound(900, 0)]))).toEqual(["start", "utterance"]);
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
