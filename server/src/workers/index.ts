import type { Orchestrator } from "../agent/orchestrator.js";
import { logger } from "../lib/logger.js";
import type { Store } from "../store/types.js";
import type { TmsClient } from "../tms/client.js";
import type { Ingestor } from "./ingest.js";

export interface WorkerDeps {
  orch: Orchestrator;
  store: Store;
  tmsFor(apiKey: string): TmsClient;
  ingestor: Ingestor | null;
  pollEverySec: number;
  /** How long a customer message may sit unanswered before we take it that the turn was cut off. */
  recoverAfterSec: number;
}

/** Background loops. Each one skips a beat if its previous run is still going, and none can crash the process. */
export function startWorkers(d: WorkerDeps): { stop(): Promise<void> } {
  const timers: NodeJS.Timeout[] = [];
  const running = new Set<Promise<unknown>>();
  let stopped = false;

  const every = (name: string, ms: number, fn: () => Promise<unknown>, firstDelayMs = 2_000) => {
    let busy = false;
    const run = async () => {
      if (busy || stopped) return;
      busy = true;
      const p = fn().catch((err) => logger.error({ err, worker: name }, "worker run failed"));
      running.add(p);
      try {
        await p;
      } finally {
        running.delete(p);
        busy = false;
      }
    };
    const first = setTimeout(() => void run(), firstDelayMs);
    const t = setInterval(() => void run(), ms);
    timers.push(first, t);
  };

  if (d.ingestor) {
    const ing = d.ingestor;
    every("poll", d.pollEverySec * 1000, () => ing.poll(), 3_000);
    every("drain", 5_000, () => ing.drain(10), 6_000);
  }
  every("reminders", 30_000, () => d.orch.runDue(25), 10_000);
  every(
    "reconcile",
    120_000,
    () => d.orch.reconcile(),
    30_000,
  );
  every("recover", 15_000, () => d.orch.recoverUnanswered(d.recoverAfterSec * 1000), 3_000);

  return {
    async stop() {
      stopped = true;
      for (const t of timers) {
        clearTimeout(t);
        clearInterval(t);
      }
      await Promise.allSettled([...running]);
    },
  };
}
