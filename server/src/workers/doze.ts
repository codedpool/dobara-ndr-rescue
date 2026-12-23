export interface DozeOptions {
  /** The next moment something in the database falls due: a reminder, a call, a takeover running out. */
  nextDueAt(): Promise<Date | null>;
  now?: () => number;
  /** Stay up this long after the last thing that happened. */
  lingerMs?: number;
  /** How long one planned look lasts: long enough for every loop to come round once. */
  lookMs?: number;
  /** With nothing due, look again after this long anyway. */
  checkMs?: number;
}

/** Overdue by more than this while the loops were running means it was tried and could not be done. */
const TRIED_MS = 60_000;

/**
 * Lets the database sleep when nothing is happening. Neon bills by the hour it is awake and suspends after five quiet
 * minutes, so loops that query it every few seconds would use up a month's free allowance in about 17 days. The loops
 * run at full speed while conversations are moving; after that we ask once when the next thing is due and stay away
 * until then. Every change to a conversation goes through this process, so nothing can fall due earlier unseen.
 */
export class Doze {
  private awakeUntil: number;
  private wakeAt: number | null = null;
  private readonly now: () => number;
  private readonly linger: number;
  private readonly look: number;
  private readonly check: number;

  constructor(private readonly o: DozeOptions) {
    this.now = o.now ?? Date.now;
    this.linger = o.lingerMs ?? 10 * 60_000;
    this.look = o.lookMs ?? 150_000;
    this.check = o.checkMs ?? 60 * 60_000;
    this.awakeUntil = this.now() + this.linger;
  }

  /** Something happened: run at full speed again. */
  touch(): void {
    this.awakeUntil = this.now() + this.linger;
    this.wakeAt = null;
  }

  /** May a loop use the database now? */
  async awake(): Promise<boolean> {
    if (this.now() < this.awakeUntil) return true;
    if (this.wakeAt === null) {
      const due = (await this.o.nextDueAt())?.getTime();
      const now = this.now();
      if (now < this.awakeUntil) return true; // something happened while we asked
      const check = now + this.check;
      this.wakeAt = due === undefined || due < now - TRIED_MS ? check : Math.min(due, check);
    }
    if (this.now() < this.wakeAt) return false;
    this.wakeAt = null;
    this.awakeUntil = this.now() + this.look;
    return true;
  }
}
