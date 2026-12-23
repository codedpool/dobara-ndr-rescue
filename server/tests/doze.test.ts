import { describe, expect, it } from "vitest";
import { Doze } from "../src/workers/doze.js";

const MIN = 60_000;

function setup(due: () => number | null = () => null) {
  let t = 0;
  let asked = 0;
  const doze = new Doze({ now: () => t, nextDueAt: async () => { asked++; const d = due(); return d === null ? null : new Date(d); } });
  return { doze, at: (ms: number) => { t = ms; return doze.awake(); }, set: (ms: number) => { t = ms; }, asked: () => asked };
}

describe("letting the database sleep", () => {
  it("runs at full speed after a start or a change, then asks once and stays away", async () => {
    const s = setup();
    expect(await s.at(0)).toBe(true);
    expect(await s.at(9 * MIN)).toBe(true);
    expect(s.asked()).toBe(0);
    for (let m = 11; m < 70; m++) expect(await s.at(m * MIN), `minute ${m}`).toBe(false);
    expect(s.asked()).toBe(1);
  });

  it("wakes the moment the next reminder is due, not at the next check", async () => {
    const s = setup(() => 40 * MIN);
    expect(await s.at(11 * MIN)).toBe(false);
    expect(await s.at(40 * MIN - 1)).toBe(false);
    expect(await s.at(40 * MIN)).toBe(true);
    expect(await s.at(42 * MIN)).toBe(true); // long enough for every loop to come round
  });

  it("looks in once an hour even with nothing due", async () => {
    const s = setup();
    expect(await s.at(11 * MIN)).toBe(false);
    expect(await s.at(71 * MIN)).toBe(true);
    expect(await s.at(74 * MIN)).toBe(false);
    expect(s.asked()).toBe(2);
  });

  it("a message wakes it at once and the plan is made afresh", async () => {
    let due: number | null = null;
    const s = setup(() => due);
    expect(await s.at(20 * MIN)).toBe(false);
    s.set(25 * MIN);
    s.doze.touch();
    due = 155 * MIN; // that message's reminder
    expect(await s.at(26 * MIN)).toBe(true);
    expect(await s.at(36 * MIN)).toBe(false);
    expect(await s.at(97 * MIN)).toBe(true); // the hourly look
    expect(await s.at(100 * MIN)).toBe(false);
    expect(await s.at(155 * MIN)).toBe(true);
  });

  it("something that stays overdue cannot keep it up for ever", async () => {
    const s = setup(() => 5 * MIN);
    expect(await s.at(11 * MIN)).toBe(false);
    expect(await s.at(30 * MIN)).toBe(false);
    expect(await s.at(71 * MIN)).toBe(true);
  });

  it("something that falls due just as it dozes off is still done", async () => {
    const s = setup(() => 10 * MIN + 1);
    expect(await s.at(10 * MIN + 20_000)).toBe(true);
  });
});
