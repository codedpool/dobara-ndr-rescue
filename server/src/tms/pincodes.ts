import type { TmsClient } from "./client.js";
import { Priority } from "./limiter.js";

export interface PincodeAnswer {
  pincode: string;
  valid: boolean;
  serviceable: boolean;
  checkedAt: Date;
}

const HOUR = 3_600_000;

/**
 * "Does the courier deliver here?", asked of the TMS and remembered for a while, so the desk and the agent can ask
 * freely without spending the 30-requests-a-minute allowance twice on one pincode. A "no" is forgotten sooner than
 * a "yes": it is the answer that costs a delivery if it goes out of date.
 */
export class PincodeDirectory {
  private known = new Map<string, PincodeAnswer>();
  private asking = new Map<string, Promise<PincodeAnswer>>();

  constructor(private readonly o: { yesMs?: number; noMs?: number; max?: number; now?: () => number } = {}) {}

  /** `scope` keeps the answers of different TMS accounts apart. Throws when the TMS cannot be reached and nothing is known. */
  async lookup(scope: string, tms: Pick<TmsClient, "getPincode">, pincode: string, priority: number = Priority.chat): Promise<PincodeAnswer> {
    const key = `${scope}|${pincode}`;
    const now = (this.o.now ?? Date.now)();
    const hit = this.known.get(key);
    if (hit && now - hit.checkedAt.getTime() < (hit.serviceable ? this.o.yesMs ?? 6 * HOUR : this.o.noMs ?? HOUR / 2)) return hit;
    const running = this.asking.get(key);
    if (running) return running;
    const ask = tms.getPincode(pincode, priority).then(
      (i) => {
        const a: PincodeAnswer = { pincode, valid: i.valid, serviceable: i.valid && i.serviceable, checkedAt: new Date(now) };
        this.known.delete(key);
        this.known.set(key, a);
        if (this.known.size > (this.o.max ?? 5000)) this.known.delete(this.known.keys().next().value!);
        return a;
      },
      (err: unknown) => {
        if (hit) return hit; // an old answer beats none; the address write is checked by the TMS again anyway
        throw err;
      },
    ).finally(() => this.asking.delete(key));
    this.asking.set(key, ask);
    return ask;
  }
}
