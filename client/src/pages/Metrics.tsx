import { useCallback, useEffect, useState } from "react";
import { api, type Breakdown, type Metrics } from "../lib/api";
import { useLive, useThrottled } from "../lib/live";
import { Link } from "../lib/router";
import { label, LANGUAGE, OUTCOME, REASON, rupees, SOURCE } from "../lib/words";

const TARGET_INR = 10;
/** What sending a parcel back to the seller costs the brand (forward plus reverse freight, handling). */
const RTO_LOW_INR = 150;
const RTO_HIGH_INR = 200;

export function MetricsPage() {
  const [source, setSource] = useState("");
  const [m, setM] = useState<Metrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Metrics>(`/api/console/metrics${source ? `?source=${source}` : ""}`).then(
      (r) => {
        setM(r);
        setError(null);
      },
      (e: unknown) => setError(e instanceof Error ? e.message : "Could not load metrics"),
    );
  }, [source]);
  useEffect(load, [load]);
  const refetch = useThrottled(load, 2000);
  useLive("/api/console/events", "conversation", refetch);

  return (
    <main className="metrics">
      <header className="metrics-top">
        <h1>{!m ? "Loading…" : m.conversations === 0 ? "Nothing to measure yet" : m.rescuedPct === null ? "Nobody has been messaged yet" : <><b>{Math.round(m.rescuedPct)}%</b> of customers messaged had their delivery fixed</>}</h1>
        <select className="select" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Conversations from">
          <option value="">All conversations</option>
          {Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </header>
      {error && <p className="error">{error}</p>}
      {m && m.conversations > 0 && (
        <>
          <Outcomes m={m} />
          <div className="metrics-grid">
            <Now m={m} />
            <CostCompare m={m} />
            <Breakdowns m={m} />
          </div>
        </>
      )}
    </main>
  );
}

const fmtMin = (min: number) => (min < 1 ? "under a minute" : min < 60 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1)} h`);
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);

const SHARES: { key: string; name: string; of: string[] }[] = [
  { key: "rescued", name: "Fixed", of: ["reattempt", "address_update", "prepaid"] },
  { key: "open", name: "Still open", of: ["open"] },
  { key: "person", name: "Passed to a person", of: ["handed_off", "no_reply"] },
  { key: "rto", name: "Going back", of: ["rto"] },
  { key: "other", name: "Closed or opted out", of: [] },
];

/** Every failed delivery taken in, as one bar cut by how it ended. */
function Outcomes({ m }: { m: Metrics }) {
  const known = new Set(SHARES.flatMap((s) => s.of));
  const shares = SHARES.map((s) => {
    const rows = m.byOutcome.filter((o) => (s.of.length ? s.of.includes(o.key) : !known.has(o.key)));
    return { ...s, n: rows.reduce((t, o) => t + o.n, 0), tip: rows.map((o) => `${label(OUTCOME, o.key === "open" ? null : o.key, "Still open")} ${o.n}`).join(", ") };
  }).filter((s) => s.n > 0);
  return (
    <section className="outcomes" aria-label="How every failed delivery ended">
      <ul>
        {shares.map((s) => (
          <li key={s.key} data-share={s.key} style={{ flexGrow: s.n }} tabIndex={0} data-tip={`${s.tip}. ${pct(s.n, m.conversations)}% of ${m.conversations}`}>
            <i aria-hidden="true" /><b>{s.n}</b><span>{s.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Now({ m }: { m: Metrics }) {
  const median = m.resolveMinutesMedian;
  return (
    <section aria-label="Right now">
      <h2>Right now</h2>
      <dl className="figures">
        <div data-alert={m.needsHuman > 0 || undefined}><dd>{m.needsHuman}</dd><dt>{m.needsHuman > 0 ? <Link href="/console">waiting for a person</Link> : "waiting for a person"}</dt></div>
        <div><dd>{median === null ? "—" : fmtMin(median)}</dd><dt>from first message to fix, typically</dt></div>
        <div><dd>{m.contactedWithin30Pct === null ? "—" : `${Math.round(m.contactedWithin30Pct)}%`}</dd><dt>messaged within 30 minutes</dt></div>
      </dl>
    </section>
  );
}

/** What one rescue cost, on the same rupee scale as the return it avoided. */
function CostCompare({ m }: { m: Metrics }) {
  const per = m.cost.perRescuedInr;
  const scale = (n: number) => `${(100 * n) / RTO_HIGH_INR}%`;
  return (
    <section aria-label="What a rescue costs">
      <h2>What a rescue costs</h2>
      <div className="cost">
        <div data-over={(per !== null && per > TARGET_INR) || undefined}>
          <b>{per === null ? "—" : rupees(per, 2)}</b><span>per rescue, against a {rupees(TARGET_INR)} target</span>
          <i className="c-track">{per !== null && <i className="c-bar" style={{ width: `max(4px, ${scale(Math.min(per, RTO_HIGH_INR))})` }} />}</i>
        </div>
        <div>
          <b>{rupees(RTO_LOW_INR)} to {rupees(RTO_HIGH_INR)}</b><span>to send it back instead</span>
          <i className="c-track"><i className="c-bar c-rto" style={{ width: scale(RTO_LOW_INR) }} /><i className="c-bar c-range" style={{ width: scale(RTO_HIGH_INR - RTO_LOW_INR) }} /></i>
        </div>
      </div>
      <details className="more">
        <summary>What that adds up to</summary>
        <dl className="cost-lines">
          <dt>{m.cost.messagesSent.toLocaleString("en-IN")} messages at {rupees(m.cost.model.msgCostInr, 2)} plus {Math.round(m.cost.model.gstRate * 100)}% GST</dt><dd>{rupees(m.cost.channelInr, 2)}</dd>
          <dt>Language model, ₹{m.cost.model.usdInr} to the dollar</dt><dd>{rupees(m.cost.llmInr, 2)}</dd>
          {m.calls.placed > 0 && <><dt>Voice, {m.calls.answered} of {m.calls.placed} calls answered</dt><dd>{rupees(m.cost.voiceInr, 2)}</dd></>}
          <dt>Total</dt><dd>{rupees(m.cost.totalInr, 2)}</dd>
          <dt>Model budget used, of ${m.llmBudget.capUsd.toFixed(2)}. Past it the agent works from rules</dt><dd>${m.llmBudget.spentUsd.toFixed(2)}</dd>
        </dl>
      </details>
    </section>
  );
}

const CUTS = {
  reason: { name: "Reason", rows: (m: Metrics) => m.byReason, label: (k: string) => label(REASON, k) },
  language: { name: "Language", rows: (m: Metrics) => m.byLanguage, label: (k: string) => label(LANGUAGE, k) },
  brand: { name: "Brand", rows: (m: Metrics) => m.byBrand, label: (k: string) => k },
};

/** Fixed out of all, one cut at a time. */
function Breakdowns({ m }: { m: Metrics }) {
  const [cut, setCut] = useState<keyof typeof CUTS>("reason");
  const rows: Breakdown[] = CUTS[cut].rows(m);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <section className="cuts" aria-label="Fixed out of all conversations">
      <div className="cuts-top">
        <h2>Fixed, out of all</h2>
        <div className="segmented" role="group" aria-label="Split by">
          {(Object.keys(CUTS) as (keyof typeof CUTS)[]).map((k) => <button type="button" key={k} aria-pressed={cut === k} onClick={() => setCut(k)}>{CUTS[k].name}</button>)}
        </div>
      </div>
      <table className="bars">
        <thead className="sr-only"><tr><th>{CUTS[cut].name}</th><th>Fixed of all</th><th>Chart</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} title={`${pct(r.rescued, r.n)}% fixed`}>
              <th scope="row">{CUTS[cut].label(r.key)}</th>
              <td className="num">{r.rescued} of {r.n}</td>
              <td className="bar-cell"><span className="bar-track" style={{ width: `${(100 * r.n) / max}%` }}>{r.rescued > 0 && <span className="bar-fill" style={{ width: `${(100 * r.rescued) / r.n}%` }} />}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
