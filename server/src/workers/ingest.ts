import type { Orchestrator } from "../agent/orchestrator.js";
import { logger } from "../lib/logger.js";
import type { Store } from "../store/types.js";
import type { TmsClient } from "../tms/client.js";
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

/**
 * NDR intake. Polling only writes to the inbox (idempotent on the NDR id); a separate drain step turns
 * inbox rows into conversations. A crash between the two leaves rows claimed, and they come back after the lease.
 */
export class Ingestor {
  private readonly byHash: Map<string, string>;
  constructor(private readonly d: IngestorDeps) {
    this.byHash = new Map(d.keys.map((k) => [keyHash(k), k]));
  }

  /** Look for new open NDRs. Walks the list from the start each time, so a shrinking list never skips rows. */
  async poll(): Promise<{ fetched: number; enqueued: number }> {
    let fetched = 0;
    let enqueued = 0;
    for (const key of this.d.keys) {
      const tms = this.d.tmsFor(key);
      const h = keyHash(key);
      let room = this.d.maxNewPerCycle;
      for await (const { items } of tms.iterateNdr({ status: "open", perPage: 500, priority: Priority.poll })) {
        fetched += items.length;
        const known = await this.d.store.knownNdrIds(items.map((i) => i.ndr_id));
        const fresh = items.filter((i) => !known.has(i.ndr_id)).slice(0, room);
        if (fresh.length) {
          enqueued += await this.d.store.enqueueNdrs(fresh.map((i) => ({ ndrId: i.ndr_id, tmsKeyHash: h, awb: i.awb, payload: i as Record<string, unknown> })));
          room -= fresh.length;
        }
        if (room <= 0) break;
      }
    }
    if (enqueued) logger.info({ fetched, enqueued }, "new NDRs queued");
    return { fetched, enqueued };
  }

  /** Turn queued NDRs into conversations (first message goes out inside the sending window). */
  async drain(limit = 10): Promise<number> {
    const now = this.d.now?.() ?? new Date();
    const rows = await this.d.store.claimNdrs(limit, now, LEASE_MS);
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
