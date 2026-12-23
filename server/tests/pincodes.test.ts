import { describe, expect, it } from "vitest";
import { PincodeDirectory } from "../src/tms/pincodes.js";

function setup(answer: (p: string) => { valid: boolean; serviceable: boolean }) {
  let now = 0;
  const asked: string[] = [];
  let down = false;
  const tms = { getPincode: async (p: string) => { asked.push(p); if (down) throw new Error("down"); return { pincode: p, ...answer(p) }; } } as never;
  const dir = new PincodeDirectory({ yesMs: 1000, noMs: 100, max: 3, now: () => now });
  return { dir, tms, asked, pass: (ms: number) => { now += ms; }, fail: (v: boolean) => { down = v; } };
}

describe("PincodeDirectory", () => {
  it("asks once, even when several people ask at the same moment", async () => {
    const s = setup(() => ({ valid: true, serviceable: true }));
    await Promise.all([1, 2, 3].map(() => s.dir.lookup("a", s.tms, "400013")));
    await s.dir.lookup("a", s.tms, "400013");
    expect(s.asked).toHaveLength(1);
    await s.dir.lookup("b", s.tms, "400013"); // another TMS account may get another answer
    expect(s.asked).toHaveLength(2);
  });

  it("re-asks about a no sooner than about a yes", async () => {
    const s = setup((p) => ({ valid: true, serviceable: p === "400013" }));
    await s.dir.lookup("a", s.tms, "400013");
    expect((await s.dir.lookup("a", s.tms, "799999")).serviceable).toBe(false);
    s.pass(200);
    await s.dir.lookup("a", s.tms, "400013");
    await s.dir.lookup("a", s.tms, "799999");
    expect(s.asked).toEqual(["400013", "799999", "799999"]);
  });

  it("uses the last answer while the TMS is down, and says so plainly when there is none", async () => {
    const s = setup(() => ({ valid: true, serviceable: true }));
    await s.dir.lookup("a", s.tms, "400013");
    s.pass(5000);
    s.fail(true);
    expect((await s.dir.lookup("a", s.tms, "400013")).serviceable).toBe(true);
    await expect(s.dir.lookup("a", s.tms, "560001")).rejects.toThrow("down");
    s.fail(false);
    expect((await s.dir.lookup("a", s.tms, "560001")).valid).toBe(true); // a failure is not remembered
  });

  it("a pincode that does not exist is never serviceable, and memory stays bounded", async () => {
    const s = setup((p) => ({ valid: p !== "999999", serviceable: true }));
    expect((await s.dir.lookup("a", s.tms, "999999")).serviceable).toBe(false);
    for (const p of ["100001", "100002", "100003", "100004"]) await s.dir.lookup("a", s.tms, p);
    await s.dir.lookup("a", s.tms, "100001"); // was pushed out
    expect(s.asked.filter((p) => p === "100001")).toHaveLength(2);
  });
});
