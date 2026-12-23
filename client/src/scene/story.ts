import { swing, Timeline, type Key } from "../lib/timeline";

/**
 * The choreography, in seconds. One evening and the next morning outside 14/2:
 * the rider rings, nobody comes, he leaves a slip; the chat happens on the balcony that night; he comes again.
 */
export const LENGTH = 36;

export interface Beat { from: number; to: number; still: number; label: string; caption: string }
export const BEATS: Beat[] = [
  { from: 0, to: 11.4, still: 7.9, label: "First attempt", caption: "Tuesday, 5:40 pm. The rider rings, nobody comes to the door." },
  { from: 11.4, to: 19.6, still: 18.6, label: "The chat", caption: "That evening Dobara messages Kavya and she picks a new time." },
  { from: 19.6, to: LENGTH, still: 29.45, label: "Second attempt", caption: "Wednesday morning. Same rider, same door, and this time it opens." },
];
/** Night runs between these times; type over the sky turns white. */
export const isNight = (t: number) => t > 11.8 && t < 20.4;
/** The one frame that tells the whole story, for people who prefer no motion. */
export const STILL = 29.45;

export type Box = [x: number, y: number, w: number, h: number];
export const RIDER_BOX: Box = [-90, -240, 200, 256];
export const SCOOTER_BOX: Box = [-150, -244, 300, 262];
export const KAVYA_BOX: Box = [-90, -210, 180, 220];
export const AUTO_BOX: Box = [-150, -180, 300, 200];
export const CROW_BOX: Box = [-34, -24, 68, 48];

/** Puts a figure's feet at a world position. Percentages, so a resize needs no recalculation. */
const at = ([, , w, h]: Box, x: number, y: number, s = 1, face = 1) =>
  `translate(${((100 * x) / w).toFixed(2)}%, ${((100 * y) / h).toFixed(2)}%) scale(${(s * face).toFixed(3)}, ${s})`;

const show = (...spans: [number, number][]): Key[] => {
  const keys: Key[] = [[0, spans[0]?.[0] === 0 ? "1" : "0", "steps(1,end)"]];
  for (const [a, b] of spans) {
    if (a > 0) keys.push([a, "1", "steps(1,end)"]);
    if (b < LENGTH) keys.push([b, "0", "steps(1,end)"]);
  }
  return keys;
};
const fade = (...pts: [number, number][]): Key[] => pts.map(([t, v]) => [t, String(v), "ease-in-out"]);
const deg = (pts: [number, number][]): Key[] => pts.map(([t, v]) => [t, `rotate(${v}deg)`, "ease-in-out"]);

const ARRIVE = "cubic-bezier(0.2, 0.6, 0.3, 1)";
const LEAVE = "cubic-bezier(0.6, 0, 0.8, 0.5)";
const POP = "cubic-bezier(0.2, 1.5, 0.4, 1)";
const PARK = 1004, ROAD = 836;

export function direct(root: HTMLElement): Timeline {
  const tl = new Timeline(root, LENGTH);

  // ---- the light
  tl.track("sun", "transform", [[0, "translateY(0%)"], [8.6, "translateY(0%)", "ease-in"], [11.8, "translateY(230%)", "steps(1,end)"], [19.4, "translateY(230%)", "ease-out"], [22.6, "translateY(0%)"]]);
  tl.track("sky-dusk", "opacity", fade([0, 0], [8.8, 0], [10.6, 1], [13, 1], [13.1, 0]));
  tl.track("sky-morning", "opacity", fade([0, 0], [13.2, 0], [13.4, 1], [33.2, 1], [35.6, 0]));
  tl.track("sky-night", "opacity", fade([0, 0], [10.8, 0], [12.8, 1], [19.4, 1], [21.4, 0]));
  tl.track("night", "opacity", fade([0, 0], [10.6, 0], [12.8, 1], [19.4, 1], [21.2, 0]));
  tl.track("moon", "transform", [[0, "translateY(120%)"], [11.8, "translateY(120%)", "ease-out"], [14, "translateY(0%)"], [19.2, "translateY(-8%)", "ease-in"], [20.8, "translateY(-90%)"]]);
  tl.track("moon", "opacity", fade([0, 0], [11.8, 0], [13, 1], [19.6, 1], [20.6, 0]));
  tl.track("lamp", "opacity", [[0, "0", "steps(1,end)"], [12.3, "1", "steps(1,end)"], [12.4, "0.2", "steps(1,end)"], [12.5, "1", "steps(1,end)"], [12.6, "0.3", "steps(1,end)"], [12.8, "1", "steps(1,end)"], [20.3, "0", "steps(1,end)"]]);
  tl.track("glow-balcony", "opacity", show([13, 20]));
  tl.track("glow-window", "opacity", show([13.5, 19.7]));
  tl.track("glow-next", "opacity", show([12.6, 20.2]));

  // ---- scooter, twice along the same line
  const ride = (x: number) => at(SCOOTER_BOX, x, ROAD);
  tl.track("scooter", "transform", [
    [0, ride(-280), ARRIVE], [2.5, ride(PARK)], [9.5, ride(PARK), LEAVE], [11.1, ride(1900), "steps(1,end)"],
    [20.4, ride(-280), ARRIVE], [23, ride(PARK)], [33, ride(PARK), LEAVE], [34.6, ride(1900), "steps(1,end)"], [35.9, ride(-280)],
  ]);
  const roll = (d: number) => `rotate(${d}deg)`;
  tl.track("wheel", "transform", [
    [0, roll(0), ARRIVE], [2.5, roll(2940)], [9.5, roll(2940), LEAVE], [11.1, roll(4990)],
    [20.4, roll(4990), ARRIVE], [23, roll(7930)], [33, roll(7930), LEAVE], [34.6, roll(9980)],
  ]);
  const bump = (a: number, b: number) => swing(a, b, 0.17, "translateY(-2.5px)", "translateY(1px)", "translateY(0px)");
  tl.track("bounce", "transform", [...bump(0, 2.3), ...bump(9.5, 11), ...bump(20.4, 22.8), ...bump(33, 34.4)]);
  tl.track("puff", "opacity", [[0, "0"], [9.5, "0", "steps(1,end)"], [9.51, "0.9"], [10.5, "0"], [33, "0", "steps(1,end)"], [33.01, "0.9"], [34, "0"]]);
  tl.track("puff", "transform", [[0, "scale(0.3)"], [9.5, "scale(0.3)", "ease-out"], [10.5, "translateX(-40px) scale(1.5)", "steps(1,end)"], [33, "scale(0.3)", "ease-out"], [34, "translateX(-40px) scale(1.5)"]]);
  tl.track("seated", "opacity", show([0, 2.55], [9.35, 23.05], [32.85, LENGTH]));

  // ---- rider on foot
  const r = (x: number, y: number, s: number, face = 1) => at(RIDER_BOX, x, y, s, face);
  tl.track("rider", "opacity", show([2.55, 9.35], [23.05, 32.85]));
  const hopOff = (t: number): Key[] => [[t, r(988, 806, 0.98), "ease-out"], [t + 0.2, r(1024, 746, 0.94), "ease-in"], [t + 0.42, r(1050, 750, 0.9), "linear"]];
  const hopOn = (t: number): Key[] => [[t, r(1050, 750, 0.9, -1), "ease-out"], [t + 0.2, r(1022, 746, 0.94, -1), "ease-in"], [t + 0.4, r(992, 806, 0.98, -1), "steps(1,end)"]];
  tl.track("rider", "transform", [
    ...hopOff(2.55), [3.8, r(1108, 744, 0.86)], [6, r(1108, 744, 0.86)], [6.5, r(1180, 744, 0.86)], [7.75, r(1180, 744, 0.86), "steps(1,end)"],
    [7.8, r(1180, 744, 0.86, -1)], ...hopOn(8.95),
    ...hopOff(23.05), [24.2, r(1108, 744, 0.86)], [25.6, r(1108, 744, 0.86), "ease-in-out"], [26, r(1132, 744, 0.86)], [31.1, r(1132, 744, 0.86), "steps(1,end)"],
    [31.15, r(1132, 744, 0.86, -1)], ...hopOn(32.45),
  ]);
  const walks: [number, number][] = [[2.95, 3.85], [6, 6.5], [7.8, 8.95], [23.45, 24.25], [25.6, 26], [31.15, 32.45]];
  const step = (a: string, b: string) => walks.flatMap(([s, e]) => swing(s, e, 0.25, a, b, "rotate(0deg)"));
  tl.track("r-leg-near", "transform", step("rotate(24deg)", "rotate(-24deg)"));
  tl.track("r-leg-far", "transform", step("rotate(-24deg)", "rotate(24deg)"));
  tl.track("r-body", "transform", walks.flatMap(([s, e]) => swing(s, e, 0.125, "translateY(-3px)", "translateY(0px)", "translateY(0px)")));
  const ring = (t: number): [number, number][] => [[t, 0], [t + 0.28, -66], [t + 0.42, -58], [t + 0.55, -67], [t + 0.7, -58], [t + 0.82, -67], [t + 1.1, 0]];
  tl.track("r-arm", "transform", deg([
    [0, 0], ...ring(3.9), [5.2, 0], [5.5, -128], [6, -128], [6.2, 0], [6.5, 0], [6.8, -92], [7.1, -84], [7.4, 0],
    ...ring(24.2), [26.2, 0], [26.5, -46], [27, -46], [27.3, -62], [27.9, -62], [28.2, 0], [28.9, 0], [29.2, -112], [30.7, -112], [31, 0],
  ]));
  tl.track("r-fore", "transform", deg([
    [0, 0], [5.2, 0], [5.5, -70], [5.62, -52], [5.74, -70], [5.86, -52], [6, -70], [6.2, 0],
    [28.9, 0], [29.2, -76], [29.45, -38], [29.7, -76], [29.95, -38], [30.2, -76], [30.5, -50], [31, 0],
  ]));
  tl.track("r-cash", "opacity", show([27.75, 28.15]));
  tl.track("r-head", "transform", deg([[0, 0], [5, 0], [5.35, -13], [6, -13], [6.3, 0], [6.8, 5], [7.3, 5], [7.7, 0], [28, 0], [28.4, 7], [28.8, 0]]));
  tl.track("r-parcel", "opacity", show([0, 26.75]));
  tl.track("r-parcel", "transform", [[0, "translate(0px, 0px)"], [26.2, "translate(0px, 0px)", "ease-in-out"], [26.75, "translate(28px, -4px)", "steps(1,end)"], [33, "translate(0px, 0px)"]]);
  tl.track("r-far-arm", "transform", deg([[0, 0], [26.2, 0], [26.75, -20], [27.2, 26]]));

  // ---- the bell, the slip, the door
  tl.track("tring", "opacity", show([4.15, 4.42], [4.55, 5.05], [24.45, 24.7], [24.85, 25.25]));
  tl.track("tring", "transform", [[0, "scale(0.7)"], [4.15, "scale(0.8)", POP], [4.4, "scale(1)"], [4.55, "scale(0.9)", POP], [4.85, "scale(1.12)"], [24.45, "scale(0.8)", POP], [24.7, "scale(1)"], [24.85, "scale(0.9)", POP], [25.1, "scale(1.12)"]]);
  tl.track("slip", "opacity", fade([0, 0], [6.95, 0], [6.98, 1], [12.2, 1], [12.3, 0]));
  tl.track("slip", "transform", [[0, "rotate(0deg)"], [6.98, "rotate(9deg)", "ease-out"], [7.3, "rotate(-4deg)"], [9.6, "rotate(-4deg)", "ease-out"], [9.9, "rotate(8deg)", "ease-in-out"], [10.4, "rotate(-6deg)"]]);
  tl.track("door", "transform", [[0, "scaleX(1)"], [25.2, "scaleX(1)", "ease-out"], [25.65, "scaleX(0.17)"], [31.8, "scaleX(0.17)", "ease-in"], [32.2, "scaleX(1)"]]);

  // ---- Kavya, on the balcony and then at the door
  tl.track("kavya-up", "opacity", fade([0, 0], [13.3, 0], [13.5, 1], [19.1, 1], [19.3, 0]));
  tl.track("kavya-up", "transform", [[0, "translateX(14%)"], [13.3, "translateX(14%)", "ease-out"], [13.9, "translateX(0%)"], [18.9, "translateX(0%)", "ease-in"], [19.3, "translateX(14%)"]]);
  tl.track("k2-head", "transform", deg([[0, 0], [14, 0], [14.3, -7], [15.4, -7], [15.7, 0], [17.3, 0], [17.6, 7], [18.2, 0]]));
  tl.track("k2-thumb", "transform", [[0, "translateY(0px)"], ...swing(15, 16, 0.16, "translateY(3px)", "translateY(-2px)", "translateY(0px)")]);
  const k = (x: number) => at(KAVYA_BOX, x, 728, 0.86);
  tl.track("kavya", "opacity", show([25.2, 32.15]));
  tl.track("kavya", "transform", [[0, k(1258)], [25.3, k(1258), "ease-out"], [25.9, k(1238)], [31.3, k(1238), "ease-in"], [31.9, k(1256)]]);
  tl.track("k-arm", "transform", deg([[0, 0], [26.3, 0], [26.7, 60], [27.1, 20], [27.3, 74], [27.8, 74], [28.2, 14]]));
  tl.track("k-fore", "transform", deg([[0, 0], [26.3, 0], [26.7, 20], [27.1, 40], [27.3, 6], [27.8, 6], [28.2, 60]]));
  tl.track("k-parcel", "opacity", show([26.75, 34]));
  tl.track("k-parcel", "transform", [[0, "translate(-14px, -6px)"], [26.75, "translate(-14px, -6px)", "ease-in-out"], [27.2, "translate(24px, 6px)"]]);
  tl.track("k-cash", "opacity", show([27.05, 27.75]));
  tl.track("k-head", "transform", deg([[0, 0], [26.3, 0], [26.6, -8], [27.4, 0], [28.4, 0], [28.7, -7], [29.1, 0]]));

  // ---- the dog has opinions
  const flop = "rotate(-24deg)", up = "rotate(6deg)";
  tl.track("dog-head", "transform", [[0, flop], [2.3, flop, "ease-out"], [2.7, up], [8.8, up, "ease-in-out"], [9.8, flop], [22.4, flop, "ease-out"], [22.8, up], [34.8, up, "ease-in-out"], [35.6, flop]]);
  tl.track("dog-open", "opacity", show([2.4, 9.4], [22.4, 35.2]));
  tl.track("dog-shut", "opacity", show([0, 2.4], [9.4, 22.4], [35.2, LENGTH]));
  tl.track("tail", "transform", [[0, "rotate(0deg)"], ...swing(2.8, 3.8, 0.24, "rotate(-16deg)", "rotate(12deg)", "rotate(0deg)"), ...swing(25, 31.6, 0.22, "rotate(-20deg)", "rotate(16deg)", "rotate(0deg)")]);

  // ---- the street
  const auto = (x: number) => at(AUTO_BOX, x, 884, 1.3);
  tl.track("auto", "transform", [[0, auto(2100)], [10.5, auto(2100), "linear"], [13.1, auto(-560), "steps(1,end)"], [13.2, auto(2100)]]);
  tl.track("auto-wheel", "transform", [[0, "rotate(0deg)"], [10.5, "rotate(0deg)"], [13.1, "rotate(-5000deg)"]]);
  const crow = (x: number, y: number, s: number) => at(CROW_BOX, x, y, s);
  tl.track("crow-1", "transform", [[0, crow(-1000, 300, 0.8), "steps(1,end)"], [20.4, crow(700, 330, 0.8)], [25.6, crow(1700, 80, 1)]]);
  tl.track("crow-2", "transform", [[0, crow(-1000, 300, 0.6), "steps(1,end)"], [20.8, crow(620, 380, 0.6)], [26.4, crow(1700, 160, 0.8)]]);
  tl.track("wing", "transform", [[0, "scaleY(1)"], ...swing(20.4, 26.4, 0.3, "scaleY(-0.9)", "scaleY(1)", "scaleY(1)")]);
  // the washing stirs when something goes past
  tl.track("wash", "transform", [[0.4, 5.6], [21.4, 26], [33, 35.8]].flatMap(([a, b]) => swing(a!, b!, 1.2, "skewX(5deg)", "skewX(-3deg)", "skewX(0deg)")));
  tl.track("kolam", "opacity", fade([0, 0], [20.2, 0], [21.6, 1], [33.4, 1], [35, 0]));

  // ---- the chat and the stamps
  const bubble = (n: string, t: number) => {
    tl.track(n, "opacity", fade([0, 0], [t, 0], [t + 0.12, 1], [19, 1], [19.3, 0]));
    tl.track(n, "transform", [[0, "translateY(14px) scale(0.9)"], [t, "translateY(14px) scale(0.9)", POP], [t + 0.4, "translateY(0px) scale(1)"]]);
  };
  bubble("b1", 14); bubble("b2", 16); bubble("b3", 17.3);
  const stamp = (n: string, t: number, out: number) => {
    tl.track(n, "opacity", fade([0, 0], [t, 0], [t + 0.1, 1], [out, 1], [out + 0.6, 0]));
    tl.track(n, "transform", [[0, "scale(2)"], [t, "scale(2)", "cubic-bezier(0.7, 0, 1, 0.6)"], [t + 0.16, "scale(0.95)", "ease-out"], [t + 0.32, "scale(1)"]]);
  };
  stamp("stamp-missed", 7.35, 10.2);
  stamp("stamp-delivered", 28.3, 33.1);

  // ---- the lane markings under the picture fill up as it goes
  BEATS.forEach((b, i) => tl.track(`lane-${i}`, "transform", b.from ? [[0, "scaleX(0)"], [b.from, "scaleX(0)"], [b.to, "scaleX(1)"]] : [[0, "scaleX(0)"], [b.to, "scaleX(1)"]]));
  return tl;
}
