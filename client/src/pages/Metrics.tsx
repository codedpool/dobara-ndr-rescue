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
      <div className="metrics-bar">
        <h1>How the rescue is going</h1>
        <label className="field metrics-source">
          <span>Conversations from</span>
          <select className="select" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Everywhere</option>
            {Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {!m ? !error && <p className="hint">Loading…</p> : m.conversations === 0 ? (
        <p className="hint">No conversations{source ? ` from ${label(SOURCE, source).toLowerCase()}` : ""} yet, so there is nothing to measure.</p>
      ) : (
        <>
          <Funnel m={m} />
          <NowStrip m={m} />
          <CostCompare m={m} />

          <section className="metrics-cols">
            <div className="panel">
              <h2>Where they ended up</h2>
              <Bars rows={m.byOutcome.map((o) => ({ key: o.key, n: o.n }))} total={m.conversations} name={(k) => label(OUTCOME, k === "open" ? null : k, "Still open")} unit="conversations" />
            </div>
            <Breakdowns title="By language" rows={m.byLanguage} name={(k) => label(LANGUAGE, k)} />
            <Breakdowns title="By failure reason" rows={m.byReason} name={(k) => label(REASON, k)} />
            <Breakdowns title="By brand" rows={m.byBrand} name={(k) => k} />
          </section>
        </>
      )}
    </main>
  );
}

const fmtMin = (min: number) => (min < 1 ? "under a minute" : min < 60 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1)} h`);
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);

/** From the failed attempt to a fix the TMS confirmed: each step drawn against everything that came in. */
function Funnel({ m }: { m: Metrics }) {
  const steps = [
    { key: "in", n: m.conversations, name: "Failed deliveries taken in", note: "Every NDR from the TMS, demo and grader runs" },
    { key: "contacted", n: m.contacted, name: "Customers messaged", note: m.contactedWithin30Pct === null ? "" : `${m.contactedWithin30Pct}% within 30 minutes of the failed attempt` },
    { key: "rescued", n: m.rescued, name: "Rescued", note: "New slot, corrected address or prepaid, confirmed by the TMS" },
  ];
  return (
    <section className="funnel" aria-label="From failed attempt to rescue">
      <p className="funnel-lead">
        {m.rescuedPct === null ? "Nobody has been messaged yet." : (
          <><strong>{m.rescuedPct}%</strong> of the customers we messaged had their delivery fixed.</>
        )}
      </p>
      <ol className="funnel-steps">
        {steps.map((s) => {
          const tip = `${s.name}: ${s.n} (${pct(s.n, m.conversations)}% of all taken in)`;
          return (
            <li key={s.key} data-step={s.key} tabIndex={0} data-tip={tip} aria-label={tip}>
              <span className="f-name">{s.name}{s.note && <small>{s.note}</small>}</span>
              <span className="f-n">{s.n.toLocaleString("en-IN")}</span>
              <span className="f-track"><span className="f-bar" style={{ width: `${Math.max(0.6, pct(s.n, m.conversations))}%` }} /></span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function NowStrip({ m }: { m: Metrics }) {
  return (
    <section className="now-strip" aria-label="Right now">
      <div className="now" data-alert={m.needsHuman > 0 || undefined}>
        <p className="now-n"><span className="now-flag">{m.needsHuman}</span></p>
        <p className="now-l">waiting for a person{m.needsHuman > 0 && <> <Link href="/console">open the desk</Link></>}</p>
      </div>
      <div className="now">
        <p className="now-n">{m.active}</p>
        <p className="now-l">still talking to the agent</p>
      </div>
      <div className="now">
        <p className="now-n">{m.resolveMinutesMedian === null ? "—" : fmtMin(m.resolveMinutesMedian)}</p>
        <p className="now-l">median from first message to fix{m.resolveMinutesP90 !== null && m.resolveMinutesMedian !== null && fmtMin(m.resolveMinutesP90) !== fmtMin(m.resolveMinutesMedian) && `; the slowest tenth take ${fmtMin(m.resolveMinutesP90)} or more`}</p>
      </div>
      <div className="now">
        <p className="now-n">{m.rto}</p>
        <p className="now-l">returning to seller, {m.noReply} no reply, {m.optedOut} opted out</p>
      </div>
    </section>
  );
}

/** What one rescue cost, on the same rupee scale as the return it avoided. */
function CostCompare({ m }: { m: Metrics }) {
  const per = m.cost.perRescuedInr;
  const scale = (n: number) => `${(100 * n) / RTO_HIGH_INR}%`;
  const over = per !== null && per > TARGET_INR;
  return (
    <section className="panel cost" aria-label="What a rescue costs">
      <h2>What a rescue costs, next to the return it saves</h2>
      <div className="cost-rows">
        <div className="cost-row">
          <span className="c-name">Dobara, per rescued shipment</span>
          <span className="c-n">{per === null ? "No rescues yet" : over ? <span className="marker">{rupees(per, 2)}</span> : rupees(per, 2)}</span>
          <span className="c-track">
            {per !== null && <span className="c-bar" style={{ width: `max(3px, ${scale(Math.min(per, RTO_HIGH_INR))})` }} />}
            <span className="c-target" style={{ left: scale(TARGET_INR) }} title={`Target ${rupees(TARGET_INR)}`} />
          </span>
        </div>
        <div className="cost-row">
          <span className="c-name">Sending it back to the seller</span>
          <span className="c-n">{rupees(RTO_LOW_INR)} to {rupees(RTO_HIGH_INR)}</span>
          <span className="c-track">
            <span className="c-bar c-rto" style={{ width: scale(RTO_LOW_INR) }} />
            <span className="c-bar c-range" style={{ width: scale(RTO_HIGH_INR - RTO_LOW_INR) }} />
          </span>
        </div>
      </div>
      <p className="hint">
        The thin line marks the {rupees(TARGET_INR)} target. In total {rupees(m.cost.totalInr, 2)}: {rupees(m.cost.llmInr, 2)} on the language model and {rupees(m.cost.channelInr, 2)} on {m.cost.messagesSent.toLocaleString("en-IN")} messages
        at {rupees(m.cost.model.msgCostInr, 2)} plus {Math.round(m.cost.model.gstRate * 100)}% GST. Model budget used: ${m.llmBudget.spentUsd.toFixed(m.llmBudget.spentUsd < 0.1 ? 4 : 2)} of ${m.llmBudget.capUsd.toFixed(2)};
        past the cap the agent falls back to rules and keeps working. Dollars at ₹{m.cost.model.usdInr}.
      </p>
    </section>
  );
}

/** One bar per row: rescued share drawn in ink, the rest of that group's conversations as a pale track. */
function Breakdowns({ title, rows, name }: { title: string; rows: Breakdown[]; name: (k: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="panel">
      <h2>{title}</h2>
      <p className="hint legend"><span className="key key-fill" aria-hidden="true" />Rescued <span className="key key-track" aria-hidden="true" />All conversations</p>
      <table className="bars">
        <thead className="sr-only"><tr><th>Group</th><th>Rescued of total</th><th>Chart</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const tip = `${name(r.key)}: ${r.rescued} rescued of ${r.n} (${pct(r.rescued, r.n)}%)`;
            return (
              <tr key={r.key} tabIndex={0} data-tip={tip} aria-label={tip}>
                <th scope="row">{name(r.key)}</th>
                <td className="num">{r.rescued}/{r.n}</td>
                <td className="bar-cell">
                  <span className="bar-track" style={{ width: `${(100 * r.n) / max}%` }}>
                    {r.rescued > 0 && <span className="bar-fill" style={{ width: `${(100 * r.rescued) / r.n}%` }} />}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ rows, total, name, unit }: { rows: { key: string; n: number }[]; total: number; name: (k: string) => string; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <table className="bars">
      <thead className="sr-only"><tr><th>Outcome</th><th>Count</th><th>Chart</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const tip = `${name(r.key)}: ${r.n} ${unit} (${pct(r.n, total)}%)`;
          return (
            <tr key={r.key} tabIndex={0} data-tip={tip} aria-label={tip}>
              <th scope="row">{name(r.key)}</th>
              <td className="num">{r.n}</td>
              <td className="bar-cell"><span className="bar-track solid" style={{ width: `${(100 * r.n) / max}%` }} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
