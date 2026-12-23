import type { Orchestrator } from "../agent/orchestrator.js";
import { logger } from "../lib/logger.js";
import type { Store } from "../store/types.js";
import { toPageNumber, type TmsClient } from "../tms/client.js";
import { keyHash } from "../tms/factory.js";
import { Priority } from "../tms/limiter.js";
import { ndrEventSchema } from "../tms/types.js";

export interface IngestorDeps {
  store: Store;
  orch: Orchestrator;
  tmsFor(apiKey: string): TmsClient;
  keys: string[];
  maxNewPerCycle: number;
  now?: () => Date;
}

const LEASE_MS = 2 * 60_000;
const LOOK_MS = 2 * LEASE_MS;
/** Older pages re-read per poll: 40 pages come round about every 20 minutes. */
const SWEEP_PAGES = 2;

/**
 * NDR intake. Polling only writes to the inbox (idempotent on the NDR id); a separate drain step turns
 * inbox rows into conversations. A crash between the two leaves rows claimed, and they come back after the lease.
 */
export class Ingestor {
  private readonly byHash: Map<string, string>;
  /** Per key: the last page, how many rows a page holds, and the next older page to re-read. Safe to lose. */
  private readonly place = new Map<string, { last: number; size: number; sweep: number }>();
  /** Ids known to be in the inbox already, so a poll that finds nothing new never touches the database. */
  private readonly seen = new Set<string>();
  /** The inbox may hold work until this moment; after it, draining is pointless until a poll queues something. */
  private lookUntil: number;
  constructor(private readonly d: IngestorDeps) {
    this.byHash = new Map(d.keys.map((k) => [keyHash(k), k]));
    this.lookUntil = this.now().getTime() + LOOK_MS; // rows a crashed process had claimed come back within the lease
  }

  private now(): Date {
    return this.d.now?.() ?? new Date();
  }

  /**
   * Look for new open NDRs. The TMS returns 50 rows a page whatever we ask for, oldest first, so with 2,000 open NDRs
   * a full walk is 40 requests, more than a minute's allowance. New ones land at the end: every poll reads the last
   * page (and back from there while it keeps finding new rows), then re-reads a few older pages in turn, so nothing is
   * missed if a row ever turns up out of order.
   */
  async poll(): Promise<{ fetched: number; enqueued: number }> {
    let fetched = 0;
    let enqueued = 0;
    for (const key of this.d.keys) {
      const tms = this.d.tmsFor(key);
      const h = keyHash(key);
      const at = this.place.get(h) ?? { last: 1, size: 50, sweep: 1 };
      this.place.set(h, at);
      let room = this.d.maxNewPerCycle;
      const read = async (page: number) => {
        const res = await tms.listNdr({ status: "open", page, priority: Priority.poll });
        fetched += res.data.length;
        if (toPageNumber(res.next_page) !== null && res.data.length) at.size = res.data.length;
        const unseen = res.data.filter((i) => !this.seen.has(i.ndr_id));
        const known = unseen.length ? await this.d.store.knownNdrIds(unseen.map((i) => i.ndr_id)) : new Set<string>();
        for (const id of known) this.seen.add(id);
        const fresh = unseen.filter((i) => !known.has(i.ndr_id));
        const take = fresh.slice(0, room);
        if (take.length) {
          enqueued += await this.d.store.enqueueNdrs(take.map((i) => ({ ndrId: i.ndr_id, tmsKeyHash: h, awb: i.awb, payload: i as Record<string, unknown> })));
          room -= take.length;
          for (const i of take) this.seen.add(i.ndr_id);
          this.lookUntil = this.now().getTime() + LOOK_MS;
        }
        return { res, fresh: fresh.length, left: fresh.length - take.length };
      };

      // the end of the list, following it as it grows
      const done = new Set<number>();
      let page = at.last;
      let first = await read(page);
      done.add(page);
      const total = first.res.total;
      const last = total !== undefined ? Math.max(1, Math.ceil(total / at.size)) : at.last;
      if (last !== page) { page = last; if (room > 0) { first = await read(page); done.add(page); } }
      at.last = last;
      for (let p = page - 1; p >= 1 && room > 0 && first.fresh > 0; p--) {
        if (done.has(p)) continue;
        first = await read(p);
        done.add(p);
      }

      // a few older pages, picking up where the last poll stopped
      for (let n = 0; n < SWEEP_PAGES && room > 0; n++) {
        if (at.sweep > last && total !== undefined) at.sweep = 1;
        if (done.has(at.sweep)) { at.sweep++; continue; }
        const r = await read(at.sweep);
        done.add(at.sweep);
        if (r.left > 0) break; // come back for the rest of this page
        const next = toPageNumber(r.res.next_page);
        at.sweep = next ?? 1;
        if (next === null) break;
      }
    }
    if (enqueued) logger.info({ fetched, enqueued }, "new NDRs queued");
    return { fetched, enqueued };
  }

  /** Turn queued NDRs into conversations (first message goes out inside the sending window). */
  async drain(limit = 10): Promise<number> {
    const now = this.now();
    if (now.getTime() > this.lookUntil) return 0;
    const rows = await this.d.store.claimNdrs(limit, now, LEASE_MS);
    if (rows.length) this.lookUntil = now.getTime() + LOOK_MS;
    let started = 0;
    for (const row of rows) {
      try {
        const key = this.byHash.get(row.tmsKeyHash);
        const parsed = ndrEventSchema.safeParse(row.payload);
        if (!key || !parsed.success) {
          await this.d.store.finishNdr(row.ndrId, "failed", !key ? "unknown TMS key" : "payload did not parse");
          continue;
        }
        const ev = parsed.data;
        // a retry after a crash must not create a second conversation
        if ((await this.d.store.conversationsByAwb(ev.awb)).some((c) => c.ndrId === ev.ndr_id)) {
          await this.d.store.finishNdr(row.ndrId, "done");
          continue;
        }
        // leave shipments alone that are already settled or belong to someone who opted out
        const ship = await this.d.tmsFor(key).getShipment(ev.awb, Priority.poll);
        if (ship.opted_out) await this.d.store.suppress(this.d.orch.hashPhone(ev.customer.phone), ev.awb, "tms_opt_out");
        if (ship.opted_out || ship.status !== "NDR") {
          await this.d.store.finishNdr(row.ndrId, "skipped", ship.opted_out ? "customer opted out" : `shipment is ${ship.status}`);
          continue;
        }
        await this.d.orch.start(ev, key, { source: "poller", enforceWindow: true });
        await this.d.store.finishNdr(row.ndrId, "done");
        started++;
      } catch (err) {
        logger.warn({ err, ndrId: row.ndrId }, "could not start conversation; will retry");
        await this.d.store.retryNdr(row.ndrId, err instanceof Error ? err.message : String(err));
      }
    }
    return started;
  }
}
