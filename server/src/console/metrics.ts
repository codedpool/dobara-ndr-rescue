import { sendMinutesBetween, type SendWindow } from "../agent/window.js";
import { ARCHIVED, waitsForPerson, type StatsRow } from "../store/types.js";

export interface CostModel {
  usdInr: number;
  msgCostInr: number;
  gstRate: number;
}

export interface Breakdown {
  key: string;
  n: number;
  rescued: number;
}

export interface Metrics {
  conversations: number;
  /** Sandbox backlog closed in bulk without an answer. Not part of any other number here. */
  archived: number;
  contacted: number;
  /** Share of contacted customers messaged within 30 minutes of the failed attempt, counting only sending hours. */
  contactedWithin30Pct: number | null;
  active: number;
  resolved: number;
  /** Customer-confirmed fix the TMS accepted: re-attempt booked, address corrected, or switched to prepaid. */
  rescued: number;
  rescuedPct: number | null;
  rto: number;
  optedOut: number;
  noReply: number;
  /** Waiting for a person right now: not finished, and nobody has taken it over. */
  needsHuman: number;
  /** Minutes from first contact to resolution. */
  resolveMinutesMedian: number | null;
  resolveMinutesP90: number | null;
  calls: { placed: number; answered: number; /** Rescued conversations in which the customer picked up. */ rescued: number };
  cost: { llmInr: number; channelInr: number; voiceInr: number; totalInr: number; perRescuedInr: number | null; messagesSent: number; model: CostModel };
  byLanguage: Breakdown[];
  byReason: Breakdown[];
  byBrand: Breakdown[];
  byOutcome: { key: string; n: number }[];
}

const RESCUED = new Set(["reattempt", "address_update", "prepaid"]);
export const isRescued = (outcome: string | null) => outcome !== null && RESCUED.has(outcome);

function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

const round = (n: number | null, d = 1) => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d);

function breakdown(rows: StatsRow[], key: (r: StatsRow) => string): Breakdown[] {
  const m = new Map<string, Breakdown>();
  for (const r of rows) {
    const k = key(r);
    const b = m.get(k) ?? { key: k, n: 0, rescued: 0 };
    b.n++;
    if (isRescued(r.outcome)) b.rescued++;
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

export const DAY_WINDOW: SendWindow = { start: "07:00", end: "21:00" };

/** How long the customer waited for our first message, in sending hours, from the failed attempt (or from when we heard of it). */
export const waitedMinutes = (c: { attemptedAt: Date | null; startedAt: Date; firstContactAt: Date | null }, now: Date, w = DAY_WINDOW): number =>
  sendMinutesBetween(c.attemptedAt ?? c.startedAt, c.firstContactAt ?? now, w);

export function computeMetrics(all: StatsRow[], cost: CostModel, now = new Date(), window = DAY_WINDOW): Metrics {
  const rows = all.filter((r) => r.outcome !== ARCHIVED);
  const contacted = rows.filter((r) => r.firstContactAt);
  const within30 = contacted.filter((r) => waitedMinutes(r, now, window) <= 30).length;
  const rescued = rows.filter((r) => isRescued(r.outcome)).length;
  const durations = rows
    .filter((r) => r.status === "resolved" && r.resolvedAt)
    .map((r) => (r.resolvedAt!.getTime() - (r.firstContactAt ?? r.startedAt).getTime()) / 60_000)
    .sort((a, b) => a - b);
  const llmInr = rows.reduce((a, r) => a + r.llmUsd, 0) * cost.usdInr;
  const messagesSent = rows.reduce((a, r) => a + r.sent, 0);
  const channelInr = messagesSent * cost.msgCostInr * (1 + cost.gstRate);
  const voiceInr = rows.reduce((a, r) => a + r.voiceInr, 0);
  const totalInr = llmInr + channelInr + voiceInr;
  const outcomes = new Map<string, number>();
  for (const r of rows) outcomes.set(r.outcome ?? "open", (outcomes.get(r.outcome ?? "open") ?? 0) + 1);

  return {
    conversations: rows.length,
    archived: all.length - rows.length,
    contacted: contacted.length,
    contactedWithin30Pct: contacted.length ? round((100 * within30) / contacted.length) : null,
    active: rows.filter((r) => r.status === "active").length,
    resolved: rows.filter((r) => r.status === "resolved").length,
    rescued,
    rescuedPct: contacted.length ? round((100 * rescued) / contacted.length) : null,
    rto: rows.filter((r) => r.outcome === "rto").length,
    optedOut: rows.filter((r) => r.status === "opted_out").length,
    noReply: rows.filter((r) => r.status === "no_reply").length,
    needsHuman: rows.filter((r) => waitsForPerson(r, now)).length,
    resolveMinutesMedian: round(quantile(durations, 0.5)),
    resolveMinutesP90: round(quantile(durations, 0.9)),
    calls: {
      placed: rows.reduce((a, r) => a + r.calls, 0),
      answered: rows.reduce((a, r) => a + r.callsAnswered, 0),
      rescued: rows.filter((r) => r.callsAnswered > 0 && isRescued(r.outcome)).length,
    },
    cost: {
      llmInr: round(llmInr, 2)!,
      channelInr: round(channelInr, 2)!,
      voiceInr: round(voiceInr, 2)!,
      totalInr: round(totalInr, 2)!,
      perRescuedInr: rescued ? round(totalInr / rescued, 2) : null,
      messagesSent,
      model: cost,
    },
    byLanguage: breakdown(rows, (r) => r.language ?? "not yet known"),
    byReason: breakdown(rows, (r) => r.reasonCode),
    byBrand: breakdown(rows, (r) => r.brand),
    byOutcome: [...outcomes].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n),
  };
}
